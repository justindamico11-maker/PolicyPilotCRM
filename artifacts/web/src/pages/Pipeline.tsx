import { useState, useMemo } from "react";
import { Link } from "wouter";
import { Search, Phone, MessageSquare, ChevronRight, UserCheck, Plus, Send, Sparkles, Clock } from "lucide-react";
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
  customFetch,
} from "@workspace/api-client-react";
import type { Lead } from "@workspace/api-client-react";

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

const STAGE_COLORS: Record<string, string> = {
  "New Lead": "bg-blue-50 text-blue-700 border-blue-200",
  "Contacted": "bg-amber-50 text-amber-700 border-amber-200",
  "Appt Set": "bg-violet-50 text-violet-700 border-violet-200",
  "Presented": "bg-orange-50 text-orange-700 border-orange-200",
  "Closed Won": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Not Interested": "bg-slate-50 text-slate-600 border-slate-200",
};

export default function Pipeline() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [activeStage, setActiveStage] = useState<string>("All");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [freshScriptId, setFreshScriptId] = useState<string>("");
  const [agedScriptId, setAgedScriptId] = useState<string>("");
  const [addOpen, setAddOpen] = useState(false);
  const [newLead, setNewLead] = useState({ name: "", phone: "", address: "", mortgageCompany: "", loanAmount: "" });

  const { data: leads = [], isLoading } = useListLeads(
    search ? { search } : undefined,
    { query: { queryKey: getListLeadsQueryKey(search ? { search } : undefined) } }
  );
  const { data: stats } = useGetPipelineStats();
  const bulkSmsMut = useBulkSms();
  const createLeadMut = useCreateLead();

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

  const filtered = useMemo(() =>
    activeStage === "All" ? leads : leads.filter(l => l.stage === activeStage),
    [leads, activeStage]
  );

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });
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
      <div className="border-b border-border bg-card px-6 py-4 flex items-center gap-4">
        <div>
          <h1 className="font-display text-xl text-foreground leading-tight">Pipeline</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {leads.length} {leads.length === 1 ? "lead" : "leads"}
          </p>
        </div>
        <div className="flex-1 max-w-sm ml-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9 h-9 bg-background"
              placeholder="Search leads..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="flex gap-2 ml-auto">
          {selected.size > 0 && (
            <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)}>
              <Send className="w-4 h-4 mr-2" />
              SMS {selected.size}
            </Button>
          )}
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Add lead
          </Button>
        </div>
      </div>

      {/* Stats bar */}
      {stats && (
        <div className="border-b border-border bg-secondary/40 px-6 py-3 flex gap-8 overflow-x-auto">
          {STAGES.map(stage => (
            <div key={stage} className="flex-shrink-0">
              <div className="font-display text-lg text-foreground leading-none">
                {stats.byStage?.[stage] ?? 0}
              </div>
              <div className="text-[11px] text-muted-foreground whitespace-nowrap mt-1">
                {stage}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Stage filter tabs */}
      <div className="border-b border-border bg-card px-6 flex gap-1 overflow-x-auto">
        {["All", ...STAGES].map(stage => (
          <button
            key={stage}
            onClick={() => setActiveStage(stage)}
            className={`relative px-3 py-3 text-sm whitespace-nowrap transition-colors ${
              activeStage === stage
                ? "text-primary font-medium"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {stage}
            {stage !== "All" && stats?.byStage?.[stage] !== undefined && (
              <span className="ml-1.5 text-xs opacity-60">({stats.byStage[stage]})</span>
            )}
            {activeStage === stage && (
              <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-primary rounded-full" />
            )}
          </button>
        ))}
      </div>

      {/* Lead list */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-2">
            <p className="text-muted-foreground text-sm">No leads in this stage</p>
          </div>
        ) : (
          <div className="divide-y">
            {filtered.map((lead: Lead) => (
              <div key={lead.id} className="flex items-center gap-4 px-6 py-4 hover:bg-muted/30 transition-colors group">
                <Checkbox
                  checked={selected.has(lead.id)}
                  onCheckedChange={() => toggleSelect(lead.id)}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-medium text-foreground truncate">{lead.name}</span>
                    {lead.isContact && (
                      <UserCheck className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-sm text-muted-foreground">
                    <Phone className="w-3 h-3 flex-shrink-0" />
                    <span>{lead.phone}</span>
                    {lead.address && <span className="truncate">· {lead.address}</span>}
                  </div>
                  {lead.mortgageCompany && (
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {lead.mortgageCompany}{lead.loanAmount ? ` · ${lead.loanAmount}` : ""}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {lead.freshness === "aged" ? (
                    <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-700 font-medium">
                      <Clock className="w-3 h-3" />
                      Aged
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 font-medium">
                      <Sparkles className="w-3 h-3" />
                      Fresh
                    </span>
                  )}
                  <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${STAGE_COLORS[lead.stage] ?? "bg-gray-100 text-gray-600"}`}>
                    {lead.stage}
                  </span>
                  <Link href={`/leads/${lead.id}`}>
                    <a className="opacity-0 group-hover:opacity-100 transition-opacity">
                      <ChevronRight className="w-5 h-5 text-muted-foreground" />
                    </a>
                  </Link>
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
    </div>
  );
}
