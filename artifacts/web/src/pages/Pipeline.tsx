import { useState, useMemo, useEffect } from "react";
import { useLeadOverlay } from "@/lib/lead-overlay";
import { Search, Phone, MessageSquare, ChevronRight, UserCheck, Plus, Send, Sparkles, Clock, Skull, Trash2, Upload, ArrowUpDown, MapPin, DollarSign, CalendarDays, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useListLeads,
  getListLeadsQueryKey,
  useGetPipelineStats,
  getGetPipelineStatsQueryKey,
  useBulkSms,
  useCreateLead,
  useDeleteLead,
  customFetch,
} from "@workspace/api-client-react";
import type { Lead } from "@workspace/api-client-react";
import ImportLeadsFlow from "@/pages/Import";

type Script = {
  id: string;
  name: string;
  content: string;
  category: "general" | "fresh_outreach" | "aged_outreach" | "auto_reply_system";
  scope: "personal" | "team";
};

/** Render a {{token}} preview against a sample lead so the user can sanity
 *  check how the script will look before sending it to dozens of people. */
function previewScript(content: string, lead: Lead | undefined): string {
  if (!lead) return content;
  const firstName = (lead.name ?? "").split(/\s+/)[0] ?? "";
  const tokens: Record<string, string> = {
    firstName,
    name: lead.name ?? "",
    phone: lead.phone ?? "",
    address: lead.address ?? "",
    mortgageCompany: lead.mortgageCompany ?? "",
    loanAmount: lead.loanAmount ?? "",
  };
  let out = content;
  for (const [k, v] of Object.entries(tokens)) {
    const re = new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}|\\{\\s*${k}\\s*\\}`, "gi");
    out = out.replace(re, v);
  }
  return out;
}

const STAGES = ["New Lead", "Contacted", "Appt Set", "Presented", "Closed Won", "Not Interested"] as const;
// Display label override — underlying value stays "Closed Won" for API/DB
// compatibility, but the UI shows "Sold" everywhere.
const stageLabel = (s: string) => (s === "Closed Won" ? "Sold" : s);

// ── Filter / sort helpers ────────────────────────────────────────────
// US states (postal abbr → name). Used to extract a state from the tail
// of the lead's free-text address ("123 Main St, Detroit, MI" → "MI"),
// which is where the importer puts it. We deliberately match BOTH the
// abbreviation and the full name so manually-typed addresses work too.
const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia",
  WI: "Wisconsin", WY: "Wyoming",
};
const STATE_NAME_TO_ABBR: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATES).map(([abbr, name]) => [name.toLowerCase(), abbr])
);

/** Pull a state abbreviation out of the lead's address. Looks at the
 *  comma-separated tail first (most reliable — that's where the importer
 *  appends it), then falls back to scanning the whole string. Returns
 *  "" when nothing matches. */
function extractState(address: string | null | undefined): string {
  if (!address) return "";
  const parts = address.split(",").map(p => p.trim()).filter(Boolean);
  // Walk from the end so "Detroit, MI 48226" still finds MI.
  for (let i = parts.length - 1; i >= 0; i--) {
    const tokens = parts[i].split(/\s+/);
    for (const t of tokens) {
      const abbr = t.toUpperCase().replace(/[^A-Z]/g, "");
      if (abbr.length === 2 && US_STATES[abbr]) return abbr;
    }
    const lower = parts[i].toLowerCase();
    if (STATE_NAME_TO_ABBR[lower]) return STATE_NAME_TO_ABBR[lower];
  }
  return "";
}

/** Parse the lead's free-text application date to a millisecond epoch.
 *  Accepts the formats users actually type: "1/2/2025", "January 2, 2025",
 *  "2025-01-02". Returns null when unparseable so callers can skip it
 *  cleanly during sort/filter. */
function parseAppDate(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

/** Format an annualPremiumCents value as "$1,234". Returns "" when null
 *  so callers can hide the badge entirely instead of rendering "$0". */
function formatPremium(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "";
  return `$${Math.round(cents / 100).toLocaleString()}`;
}

type SortMode = "default" | "premiumDesc" | "appDateDesc" | "appDateAsc" | "nameAsc";
const SORT_LABELS: Record<SortMode, string> = {
  default: "Newest first",
  premiumDesc: "Annual premium (high → low)",
  appDateDesc: "Application date (newest)",
  appDateAsc: "Application date (oldest)",
  nameAsc: "Name (A → Z)",
};

const STAGE_COLORS: Record<string, string> = {
  "New Lead": "bg-blue-50 text-blue-700 border-blue-200",
  "Contacted": "bg-amber-50 text-amber-700 border-amber-200",
  "Appt Set": "bg-violet-50 text-violet-700 border-violet-200",
  "Presented": "bg-orange-50 text-orange-700 border-orange-200",
  "Closed Won": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Not Interested": "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700",
};

export default function Pipeline() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { openLead } = useLeadOverlay();
  const [search, setSearch] = useState("");
  // Categorical filters layered on top of the stage tabs. Both default to
  // "any" so existing users see no behavioural change until they engage.
  const [stateFilter, setStateFilter] = useState<string>("all");
  const [sortMode, setSortMode] = useState<SortMode>("default");
  // "All" + every pipeline stage live alongside a special "Dead" view.
  // Dead leads are hidden from every other tab and only show up here,
  // where each row gets a hard-delete button.
  const [activeStage, setActiveStage] = useState<string>("All");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [freshScriptId, setFreshScriptId] = useState<string>("");
  const [agedScriptId, setAgedScriptId] = useState<string>("");
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [newLead, setNewLead] = useState({ name: "", phone: "", address: "", mortgageCompany: "", loanAmount: "" });

  const { data: leads = [], isLoading } = useListLeads(
    search ? { search } : undefined,
    { query: { queryKey: getListLeadsQueryKey(search ? { search } : undefined) } }
  );
  const { data: stats } = useGetPipelineStats();
  const bulkSmsMut = useBulkSms();
  const createLeadMut = useCreateLead();
  const deleteLeadMut = useDeleteLead();

  // Pull the agent's scripts so the bulk SMS dialog can offer label-aware
  // pickers. This is enabled only while the dialog is open to avoid an extra
  // fetch on every Pipeline visit.
  const { data: scripts = [] } = useQuery<Script[]>({
    queryKey: ["scripts"],
    queryFn: () => customFetch<Script[]>(`/api/scripts`),
    enabled: bulkOpen,
    staleTime: 30_000,
  });
  const freshScripts = scripts.filter((s) => s.category === "fresh_outreach" || s.category === "general");
  const agedScripts = scripts.filter((s) => s.category === "aged_outreach" || s.category === "general");

  // Dead leads live in their own tab and never bleed into the regular
  // pipeline filters. Everything else hides them by default.
  const isDead = (l: Lead) => l.status === "dead";
  const deadLeads = useMemo(() => leads.filter(isDead), [leads]);
  const liveLeads = useMemo(() => leads.filter((l) => !isDead(l)), [leads]);
  const showingDead = activeStage === "Dead";
  // Stage counts derived locally from liveLeads (dead excluded) so the
  // stats bar and the per-tab "(N)" badges always match the filtered list.
  const liveStageCounts = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const l of liveLeads) acc[l.stage] = (acc[l.stage] ?? 0) + 1;
    return acc;
  }, [liveLeads]);
  // Stage-scoped list before category filters apply, used as the source
  // for the State dropdown so the choices reflect what's actually in
  // view (no sense offering "TX" when there are no Texas leads).
  const stageScoped = useMemo(() => {
    if (showingDead) return deadLeads;
    if (activeStage === "All") return liveLeads;
    return liveLeads.filter((l) => l.stage === activeStage);
  }, [showingDead, deadLeads, liveLeads, activeStage]);

  const availableStates = useMemo(() => {
    const set = new Set<string>();
    for (const l of stageScoped) {
      const s = extractState(l.address);
      if (s) set.add(s);
    }
    return [...set].sort();
  }, [stageScoped]);

  const filtered = useMemo(() => {
    let list = stageScoped;
    if (stateFilter !== "all") {
      list = list.filter(l => extractState(l.address) === stateFilter);
    }
    if (sortMode === "default") return list;
    // Sort produces a new array so the React Query cache stays untouched.
    const sorted = [...list];
    if (sortMode === "premiumDesc") {
      sorted.sort((a, b) => {
        const av = (a as any).annualPremiumCents ?? -1;
        const bv = (b as any).annualPremiumCents ?? -1;
        return bv - av;
      });
    } else if (sortMode === "appDateDesc" || sortMode === "appDateAsc") {
      const dir = sortMode === "appDateDesc" ? -1 : 1;
      sorted.sort((a, b) => {
        const av = parseAppDate((a as any).applicationDate);
        const bv = parseAppDate((b as any).applicationDate);
        // Leads with no app date sink to the bottom in either direction.
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return (av - bv) * dir;
      });
    } else if (sortMode === "nameAsc") {
      sorted.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
    }
    return sorted;
  }, [stageScoped, stateFilter, sortMode]);

  const filtersActive = stateFilter !== "all" || sortMode !== "default";

  const confirmTarget = confirmDeleteId
    ? leads.find((l) => l.id === confirmDeleteId) ?? null
    : null;

  const deleteLead = (id: string) => {
    deleteLeadMut.mutate(
      { id },
      {
        onSuccess: () => {
          toast({ title: "Lead deleted permanently" });
          qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetPipelineStatsQueryKey() });
          setConfirmDeleteId(null);
        },
        onError: () =>
          toast({ title: "Failed to delete lead", variant: "destructive" }),
      },
    );
  };

  // Clear selection whenever the active tab or filters change so stale
  // selections from a previous view don't bleed into the new one.
  useEffect(() => { setSelected(new Set()); }, [activeStage, stateFilter, sortMode]);

  const allSelected = filtered.length > 0 && filtered.every((l) => selected.has(l.id));
  const someSelected = filtered.some((l) => selected.has(l.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map((l) => l.id)));
    }
  };

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });
  };

  const bulkDelete = async () => {
    const ids = Array.from(selected);
    setBulkDeleting(true);
    try {
      // The server caps bulk-delete at 500 ids per request, so chunk
      // larger selections into sequential batches. This lets agents
      // wipe entire stages (often thousands of dead leads) in one go.
      const BATCH = 500;
      for (let i = 0; i < ids.length; i += BATCH) {
        const slice = ids.slice(i, i + BATCH);
        await customFetch("/api/leads/bulk", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: slice }),
        });
      }
      toast({ title: `${ids.length} ${ids.length === 1 ? "lead" : "leads"} deleted` });
      setSelected(new Set());
      setBulkDeleteOpen(false);
      qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
      qc.invalidateQueries({ queryKey: getGetPipelineStatsQueryKey() });
    } catch (e) {
      toast({
        title: "Failed to delete leads",
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBulkDeleting(false);
    }
  };

  const sendBulk = () => {
    const usingScripts = Boolean(freshScriptId || agedScriptId);
    if (!usingScripts && !bulkMsg.trim()) return;
    bulkSmsMut.mutate(
      {
        data: {
          leadIds: Array.from(selected),
          ...(bulkMsg.trim() ? { message: bulkMsg } : {}),
          ...(freshScriptId ? { freshScriptId } : {}),
          ...(agedScriptId ? { agedScriptId } : {}),
        },
      },
      {
        onSuccess: (r) => {
          const failedNote = r.failed > 0 ? ` · ${r.failed} failed` : "";
          toast({ title: `SMS sent to ${r.sent} leads${failedNote}` });
          setBulkOpen(false);
          setBulkMsg("");
          setFreshScriptId("");
          setAgedScriptId("");
          setSelected(new Set());
        },
        onError: () => toast({ title: "Failed to send SMS", variant: "destructive" }),
      }
    );
  };

  // Pick one fresh + one aged lead from the current selection to render the
  // script preview against — gives the agent confidence the substitution works.
  const selectedLeads = leads.filter((l: Lead) => selected.has(l.id));
  const sampleFresh = selectedLeads.find((l: Lead) => l.freshness !== "aged") ?? selectedLeads[0];
  const sampleAged = selectedLeads.find((l: Lead) => l.freshness === "aged") ?? selectedLeads[0];
  const freshContent = scripts.find((s) => s.id === freshScriptId)?.content ?? "";
  const agedContent = scripts.find((s) => s.id === agedScriptId)?.content ?? "";
  const usingScripts = Boolean(freshScriptId || agedScriptId);
  const freshCount = selectedLeads.filter((l: Lead) => l.freshness !== "aged").length;
  const agedCount = selectedLeads.filter((l: Lead) => l.freshness === "aged").length;

  const addLead = () => {
    if (!newLead.name || !newLead.phone) return;
    createLeadMut.mutate(
      { data: { ...newLead, stage: "New Lead" } },
      {
        onSuccess: () => {
          toast({ title: "Lead added" });
          qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetPipelineStatsQueryKey() });
          setAddOpen(false);
          setNewLead({ name: "", phone: "", address: "", mortgageCompany: "", loanAmount: "" });
        },
        onError: () => toast({ title: "Failed to add lead", variant: "destructive" }),
      }
    );
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="border-b border-border bg-card px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-xl text-foreground leading-tight">Leads</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {leads.length} {leads.length === 1 ? "lead" : "leads"}
            </p>
          </div>
          <div className="flex gap-2 sm:hidden">
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={() => setImportOpen(true)}
              data-tour="import-leads"
            >
              <Upload className="w-4 h-4" />
            </Button>
            <Button
              size="sm"
              className="h-8 w-8 p-0 bg-emerald-100 text-emerald-700 hover:bg-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-200"
              onClick={() => setAddOpen(true)}
              data-tour="add-lead"
            >
              <Plus className="w-4 h-4" />
            </Button>
          </div>
        </div>
        <div className="flex-1 w-full sm:max-w-sm sm:ml-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9 h-9 bg-background w-full"
              placeholder="Search leads..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="hidden sm:flex gap-2 ml-auto">
          {selected.size > 0 && (
            <>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setBulkDeleteOpen(true)}
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Delete {selected.size}
              </Button>
              {!showingDead && (
                <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)}>
                  <Send className="w-4 h-4 mr-2" />
                  SMS {selected.size}
                </Button>
              )}
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setImportOpen(true)}
            data-tour="import-leads"
            className="bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200 border border-blue-300 dark:border-blue-700 transition-colors hover:bg-blue-300 hover:text-blue-900 hover:border-blue-500 dark:hover:bg-blue-700 dark:hover:text-white dark:hover:border-blue-400"
          >
            <Upload className="w-4 h-4 mr-2" />
            Upload Leads
          </Button>
          <Button
            size="sm"
            onClick={() => setAddOpen(true)}
            data-tour="add-lead"
            className="bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 transition-colors hover:bg-emerald-300 hover:text-emerald-900 hover:border-emerald-500 dark:hover:bg-emerald-700 dark:hover:text-white dark:hover:border-emerald-400"
          >
            <Plus className="w-4 h-4 mr-2" />
            Add lead
          </Button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="sm:hidden border-b border-border bg-muted/30 px-4 py-2 flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{selected.size} selected</span>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setBulkDeleteOpen(true)}
            >
              <Trash2 className="w-3 h-3 mr-1" />
              Delete
            </Button>
            {!showingDead && (
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setBulkOpen(true)}>
                <Send className="w-3 h-3 mr-1" />
                SMS
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Import dialog — same flow that used to live at /import, now
          accessible inline from the Pipeline header next to "Add lead". */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import Leads</DialogTitle>
            <DialogDescription>
              Upload a file or paste a Google Sheets link — AI maps your columns automatically.
            </DialogDescription>
          </DialogHeader>
          <ImportLeadsFlow embedded onDone={() => setImportOpen(false)} />
        </DialogContent>
      </Dialog>

      {/* Stats bar — counts derived from liveLeads so dead leads never
          inflate stage totals. We keep the stats query around for any
          future server-side rollups it provides. */}
      {stats && (
        <div className="border-b border-border bg-secondary/40 px-6 py-3 flex gap-8 overflow-x-auto">
          {STAGES.map(stage => (
            <div key={stage} className="flex-shrink-0">
              <div className="font-display text-lg text-foreground leading-none">
                {liveStageCounts[stage] ?? 0}
              </div>
              <div className="text-[11px] text-muted-foreground whitespace-nowrap mt-1">
                {stageLabel(stage)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Category filters — State + Sort. Live as a separate strip below
          the stats so they apply on top of whichever stage tab is active. */}
      <div className="border-b border-border bg-card px-6 py-2 flex flex-wrap items-center gap-2">
        <Select value={stateFilter} onValueChange={setStateFilter}>
          <SelectTrigger
            className="h-8 w-auto min-w-[10rem] text-xs"
            data-testid="filter-state"
          >
            <MapPin className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
            <SelectValue placeholder="State" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All states ({stageScoped.length})</SelectItem>
            {availableStates.length === 0 ? (
              <SelectItem value="_none" disabled>
                No states detected
              </SelectItem>
            ) : (
              availableStates.map(abbr => (
                <SelectItem key={abbr} value={abbr}>
                  {US_STATES[abbr]} ({abbr})
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>

        <Select value={sortMode} onValueChange={(v) => setSortMode(v as SortMode)}>
          <SelectTrigger
            className="h-8 w-auto min-w-[12rem] text-xs"
            data-testid="filter-sort"
          >
            <ArrowUpDown className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(SORT_LABELS) as SortMode[]).map(mode => (
              <SelectItem key={mode} value={mode}>{SORT_LABELS[mode]}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {filtersActive && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => { setStateFilter("all"); setSortMode("default"); }}
          >
            <X className="w-3.5 h-3.5 mr-1" />
            Clear filters
          </Button>
        )}

        {filtersActive && (
          <span className="text-xs text-muted-foreground ml-auto">
            Showing {filtered.length} of {stageScoped.length}
          </span>
        )}
      </div>

      {/* Stage filter tabs — "Dead" sits at the end as a separate folder
          for leads marked dead on their profile page. */}
      <div className="border-b border-border bg-card px-6 flex gap-1 overflow-x-auto">
        {["All", ...STAGES, "Dead"].map(stage => {
          const isDeadTab = stage === "Dead";
          const count = isDeadTab
            ? deadLeads.length
            : stage === "All"
              ? undefined
              : liveStageCounts[stage];
          return (
            <button
              key={stage}
              onClick={() => setActiveStage(stage)}
              className={`relative px-3 py-3 text-sm whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                activeStage === stage
                  ? isDeadTab ? "text-rose-700 font-medium" : "text-primary font-medium"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isDeadTab && <Skull className="w-3.5 h-3.5" />}
              {stage === "All" || isDeadTab ? stage : stageLabel(stage)}
              {count !== undefined && (
                <span className="text-xs opacity-60">({count})</span>
              )}
              {activeStage === stage && (
                <span
                  className={`absolute left-0 right-0 -bottom-px h-[2px] rounded-full ${
                    isDeadTab ? "bg-rose-500" : "bg-primary"
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Lead list */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-2">
            <p className="text-muted-foreground text-sm">
              {showingDead ? "No dead leads — nothing to clean up." : "No leads in this stage"}
            </p>
          </div>
        ) : (
          <div className="divide-y">
            {/* Select All bar — always visible when there are leads */}
            <div className="px-6 py-2 bg-muted/30 border-b flex items-center gap-3">
              <Checkbox
                checked={allSelected ? true : someSelected ? "indeterminate" : false}
                onCheckedChange={toggleSelectAll}
                aria-label="Select all leads"
              />
              <span className="text-xs text-muted-foreground">
                {someSelected
                  ? `${selected.size} of ${filtered.length} selected`
                  : `Select all ${filtered.length} leads`}
              </span>
              {someSelected && (
                <button
                  className="text-xs text-muted-foreground underline hover:text-foreground ml-1"
                  onClick={() => setSelected(new Set())}
                >
                  Clear
                </button>
              )}
            </div>
            {showingDead && (
              <div className="px-6 py-2.5 bg-rose-50/60 border-b border-rose-100 flex items-center gap-2 text-xs text-rose-700">
                <Skull className="w-3.5 h-3.5" />
                Dead leads are hidden from every other tab. Deleting from
                here removes the lead and its history permanently.
              </div>
            )}
            {filtered.map((lead: Lead) => (
              <div
                key={lead.id}
                className={`flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-4 sm:px-6 py-4 transition-colors group ${
                  showingDead ? "hover:bg-rose-50/40 opacity-90" : "hover:bg-muted/30"
                } ${selected.has(lead.id) ? "bg-primary/5" : ""}`}
              >
                <div className="flex items-start sm:items-center gap-3 w-full">
                  <div className="mt-1 sm:mt-0">
                    <Checkbox
                      checked={selected.has(lead.id)}
                      onCheckedChange={() => toggleSelect(lead.id)}
                    />
                  </div>
                  {/* The whole identity block is a single big tap target so an
                      agent can open the full lead profile from anywhere on the
                      name/phone/address area, not just the tiny chevron. */}
                  <button
                    type="button"
                    onClick={() => openLead(lead.id)}
                    className="flex-1 min-w-0 text-left block cursor-pointer rounded-md -mx-1 px-1 py-0.5 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    data-testid={`lead-open-${lead.id}`}
                    title="Open lead"
                  >
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="font-medium text-foreground truncate hover:underline text-base sm:text-sm">{lead.name}</span>
                        {lead.isContact && (
                          <UserCheck className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 text-sm text-muted-foreground">
                        <a
                          href={`tel:${lead.phone.replace(/\D/g, "")}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 hover:underline tabular-nums"
                        >
                          <Phone className="w-3 h-3 flex-shrink-0" />
                          {lead.phone}
                        </a>
                        {lead.address && <span className="truncate hidden sm:inline">· {lead.address}</span>}
                        {lead.address && <span className="truncate sm:hidden">{lead.address}</span>}
                      </div>
                      {lead.mortgageCompany && (
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {lead.mortgageCompany}{lead.loanAmount ? ` · ${lead.loanAmount}` : ""}
                        </div>
                      )}
                      {/* Sales metadata strip — only renders when the lead
                          actually has any of these populated, so non-sale
                          leads stay clean. */}
                      {(() => {
                        const anyLead = lead as any;
                        const premium = formatPremium(anyLead.annualPremiumCents);
                        const appDate = anyLead.applicationDate as string | undefined;
                        const carrier = anyLead.carrier as string | undefined;
                        const stateAbbr = extractState(lead.address);
                        if (!premium && !appDate && !carrier && !stateAbbr) return null;
                        // Plain text meta line — no pill bubbles. Items are
                        // separated by middots so the row stays scannable.
                        // App date moved to the end so the most-scanned info
                        // (state, premium, carrier) reads first. Bumped to
                        // sm + foreground/90 for readability on dark mode.
                        const parts: string[] = [];
                        if (stateAbbr) parts.push(stateAbbr);
                        if (premium) parts.push(`${premium}/AP`);
                        if (carrier) parts.push(carrier);
                        if (appDate) parts.push(appDate);
                        return (
                          <div className="text-sm text-foreground/90 mt-1 flex flex-wrap gap-1 items-center">
                            {parts.map((p, i) => (
                              <span key={i} className="whitespace-nowrap">
                                {p}{i < parts.length - 1 ? <span className="mx-1.5 hidden sm:inline">·</span> : ""}
                              </span>
                            ))}
                          </div>
                        );
                      })()}
                  </button>
                </div>
                <div className="flex items-center gap-2 sm:gap-3 pl-7 sm:pl-0 mt-1 sm:mt-0 flex-wrap">
                  {showingDead ? (
                    <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full border border-rose-200 bg-rose-50 text-rose-700 font-medium">
                      <Skull className="w-3 h-3" /> Dead
                    </span>
                  ) : (
                    <>
                      {lead.freshness === "aged" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-700 font-medium">
                          <Clock className="w-3 h-3" />
                          Aged lead
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 font-medium">
                          <Sparkles className="w-3 h-3" />
                          Fresh lead
                        </span>
                      )}
                      {/* Hide the "New Lead" stage pill — it's redundant with
                          the Fresh/Aged label. Other stages still show. */}
                      {lead.stage !== "New Lead" && (
                        <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${STAGE_COLORS[lead.stage] ?? "bg-muted text-muted-foreground"}`}>
                          {stageLabel(lead.stage)}
                        </span>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => openLead(lead.id)}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                    title="Open lead"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  {showingDead && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-rose-700 hover:bg-rose-100"
                      onClick={() => setConfirmDeleteId(lead.id)}
                      title="Delete permanently"
                      data-testid={`lead-delete-${lead.id}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bulk SMS dialog — script-aware, label-routed, personalized */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Bulk SMS · {selected.size} leads</DialogTitle>
            <DialogDescription>
              Pick a script per label and we'll personalize each text using
              <code className="mx-1 px-1 rounded bg-muted">{"{{firstName}}"}</code>,
              <code className="mx-1 px-1 rounded bg-muted">{"{{mortgageCompany}}"}</code>,
              and other placeholders for every lead.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
            {/* Label breakdown */}
            <div className="flex gap-2 text-xs">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                <Sparkles className="w-3 h-3" /> {freshCount} fresh
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-amber-200 bg-amber-50 text-amber-700">
                <Clock className="w-3 h-3" /> {agedCount} aged
              </span>
            </div>

            {/* Fresh script picker */}
            <div>
              <Label className="text-xs font-medium text-foreground flex items-center gap-1.5 mb-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Fresh leads script
              </Label>
              <Select value={freshScriptId || "_none"} onValueChange={(v) => setFreshScriptId(v === "_none" ? "" : v)}>
                <SelectTrigger className="text-sm">
                  <SelectValue placeholder="Pick a script…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">— None (use flat message below)</SelectItem>
                  {freshScripts.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {freshScriptId && sampleFresh && (
                <div className="mt-2 p-2.5 rounded border bg-emerald-50/40 text-xs whitespace-pre-wrap text-foreground">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                    Preview · {sampleFresh.name}
                  </div>
                  {previewScript(freshContent, sampleFresh)}
                </div>
              )}
            </div>

            {/* Aged script picker */}
            <div>
              <Label className="text-xs font-medium text-foreground flex items-center gap-1.5 mb-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                Aged leads script
              </Label>
              <Select value={agedScriptId || "_none"} onValueChange={(v) => setAgedScriptId(v === "_none" ? "" : v)}>
                <SelectTrigger className="text-sm">
                  <SelectValue placeholder="Pick a script…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">— None (use flat message below)</SelectItem>
                  {agedScripts.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {agedScriptId && sampleAged && (
                <div className="mt-2 p-2.5 rounded border bg-amber-50/40 text-xs whitespace-pre-wrap text-foreground">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                    Preview · {sampleAged.name}
                  </div>
                  {previewScript(agedContent, sampleAged)}
                </div>
              )}
            </div>

            {/* Fallback flat message */}
            <div>
              <Label className="text-xs font-medium text-foreground mb-1.5 block">
                {usingScripts ? "Fallback message (sent to leads whose label has no script)" : "Message"}
              </Label>
              <Textarea
                placeholder={usingScripts ? "Optional — used only if no script is set for that label" : "Type your message…"}
                value={bulkMsg}
                onChange={(e) => setBulkMsg(e.target.value)}
                rows={3}
                className="text-sm"
              />
              <p className="text-[10px] text-muted-foreground mt-1">
                Placeholders work here too: <code className="bg-muted px-1 rounded">{"{{firstName}}"}</code>
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button
              onClick={sendBulk}
              disabled={bulkSmsMut.isPending || (!usingScripts && !bulkMsg.trim())}
            >
              {bulkSmsMut.isPending
                ? "Sending…"
                : usingScripts
                  ? `Send ${selected.size} personalized texts`
                  : `Send to ${selected.size} leads`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add lead dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Lead</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {[
              { key: "name", label: "Full Name *", placeholder: "John & Jane Smith" },
              { key: "phone", label: "Phone *", placeholder: "+1 555 000 0000" },
              { key: "address", label: "Address", placeholder: "123 Main St, City, State" },
              { key: "mortgageCompany", label: "Mortgage Company", placeholder: "Wells Fargo" },
              { key: "loanAmount", label: "Loan Amount", placeholder: "$250,000" },
            ].map(({ key, label, placeholder }) => (
              <div key={key}>
                <Label className="text-xs text-muted-foreground mb-1 block">{label}</Label>
                <Input
                  placeholder={placeholder}
                  value={newLead[key as keyof typeof newLead]}
                  onChange={e => setNewLead(p => ({ ...p, [key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={addLead} disabled={createLeadMut.isPending || !newLead.name || !newLead.phone}>
              {createLeadMut.isPending ? "Adding..." : "Add Lead"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk delete confirmation */}
      <Dialog open={bulkDeleteOpen} onOpenChange={(open) => !open && setBulkDeleteOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {selected.size} {selected.size === 1 ? "lead" : "leads"}?</DialogTitle>
            <DialogDescription>
              {selected.size === 1
                ? "This lead and its full history — calls, messages, notes, and appointments — will be removed permanently. This cannot be undone."
                : `All ${selected.size} selected leads and their full history will be removed permanently. This cannot be undone.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              disabled={bulkDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={bulkDelete}
              disabled={bulkDeleting}
              data-testid="bulk-delete-confirm"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              {bulkDeleting ? "Deleting…" : `Delete ${selected.size} permanently`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hard-delete confirmation. Only reachable from the Dead tab so
          the agent has to consciously declare the lead dead before they
          can wipe it. */}
      <Dialog
        open={confirmDeleteId !== null}
        onOpenChange={(open) => !open && setConfirmDeleteId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this lead?</DialogTitle>
            <DialogDescription>
              {confirmTarget
                ? `${confirmTarget.name} will be removed permanently along with every call, message, note, and appointment tied to them. This can't be undone.`
                : "This lead and its full history will be removed permanently."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmDeleteId(null)}
              disabled={deleteLeadMut.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => confirmDeleteId && deleteLead(confirmDeleteId)}
              disabled={deleteLeadMut.isPending}
              data-testid="lead-delete-confirm"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              {deleteLeadMut.isPending ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
