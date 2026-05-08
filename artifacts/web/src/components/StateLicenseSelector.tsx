import { useState, useMemo, useRef, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, ChevronDown, Check, X, Pencil, Plus, Trash2, Copy, CheckCheck, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  fetchStateLicenses,
  upsertStateLicense,
  deleteStateLicense,
  type StateLicense,
} from "@/lib/api-users";
import { useLeadOverlay } from "@/lib/lead-overlay";
import { customFetch } from "@workspace/api-client-react";

const US_STATES = [
  { abbr: "AL", name: "Alabama" }, { abbr: "AK", name: "Alaska" },
  { abbr: "AZ", name: "Arizona" }, { abbr: "AR", name: "Arkansas" },
  { abbr: "CA", name: "California" }, { abbr: "CO", name: "Colorado" },
  { abbr: "CT", name: "Connecticut" }, { abbr: "DE", name: "Delaware" },
  { abbr: "DC", name: "District of Columbia" }, { abbr: "FL", name: "Florida" },
  { abbr: "GA", name: "Georgia" }, { abbr: "HI", name: "Hawaii" },
  { abbr: "ID", name: "Idaho" }, { abbr: "IL", name: "Illinois" },
  { abbr: "IN", name: "Indiana" }, { abbr: "IA", name: "Iowa" },
  { abbr: "KS", name: "Kansas" }, { abbr: "KY", name: "Kentucky" },
  { abbr: "LA", name: "Louisiana" }, { abbr: "ME", name: "Maine" },
  { abbr: "MD", name: "Maryland" }, { abbr: "MA", name: "Massachusetts" },
  { abbr: "MI", name: "Michigan" }, { abbr: "MN", name: "Minnesota" },
  { abbr: "MS", name: "Mississippi" }, { abbr: "MO", name: "Missouri" },
  { abbr: "MT", name: "Montana" }, { abbr: "NE", name: "Nebraska" },
  { abbr: "NV", name: "Nevada" }, { abbr: "NH", name: "New Hampshire" },
  { abbr: "NJ", name: "New Jersey" }, { abbr: "NM", name: "New Mexico" },
  { abbr: "NY", name: "New York" }, { abbr: "NC", name: "North Carolina" },
  { abbr: "ND", name: "North Dakota" }, { abbr: "OH", name: "Ohio" },
  { abbr: "OK", name: "Oklahoma" }, { abbr: "OR", name: "Oregon" },
  { abbr: "PA", name: "Pennsylvania" }, { abbr: "RI", name: "Rhode Island" },
  { abbr: "SC", name: "South Carolina" }, { abbr: "SD", name: "South Dakota" },
  { abbr: "TN", name: "Tennessee" }, { abbr: "TX", name: "Texas" },
  { abbr: "UT", name: "Utah" }, { abbr: "VT", name: "Vermont" },
  { abbr: "VA", name: "Virginia" }, { abbr: "WA", name: "Washington" },
  { abbr: "WV", name: "West Virginia" }, { abbr: "WI", name: "Wisconsin" },
  { abbr: "WY", name: "Wyoming" },
];

const STATE_ABBRS = new Set(US_STATES.map((s) => s.abbr));

/** Try to extract a US state abbreviation from a free-text address.
 *  Addresses are usually "City, ST ZIPCODE" — we scan for any 2-letter
 *  token that matches a known state abbreviation. */
function parseStateFromAddress(address: string): string | null {
  const tokens = address.toUpperCase().match(/\b([A-Z]{2})\b/g) ?? [];
  // Scan in reverse so the state near the end (before zip) wins.
  for (const t of [...tokens].reverse()) {
    if (STATE_ABBRS.has(t)) return t;
  }
  return null;
}

function CopyLicenseButton({ number }: { number: string }) {
  const [copied, setCopied] = useState(false);
  const copy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(number).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };
  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        "p-1 rounded transition-colors flex-shrink-0",
        copied
          ? "text-emerald-500"
          : "text-muted-foreground hover:text-foreground hover:bg-muted",
      )}
      title="Copy license number"
    >
      {copied ? <CheckCheck className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

export function StateLicenseSelector() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [editingAbbr, setEditingAbbr] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const { data: licenses = [] } = useQuery<StateLicense[]>({
    queryKey: ["state-licenses"],
    queryFn: fetchStateLicenses,
    staleTime: 30_000,
  });

  const licenseMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const l of licenses) m[l.stateAbbr] = l.licenseNumber;
    return m;
  }, [licenses]);

  // ── Auto-match from active lead ────────────────────────────────────
  const { leadId } = useLeadOverlay();

  const { data: activeLead } = useQuery<{
    driversLicenseState?: string;
    address?: string;
  }>({
    queryKey: ["lead-state-hint", leadId],
    queryFn: () =>
      customFetch<{ driversLicenseState: string; address: string }>(
        `/api/leads/${leadId}`,
      ),
    enabled: !!leadId,
    staleTime: 30_000,
  });

  /** State abbreviation inferred from the open lead, or null. */
  const autoAbbr = useMemo(() => {
    if (!activeLead) return null;
    const dls = (activeLead.driversLicenseState ?? "").trim().toUpperCase();
    if (dls && STATE_ABBRS.has(dls)) return dls;
    return parseStateFromAddress(activeLead.address ?? "");
  }, [activeLead]);

  /** The license shown in the trigger:
   *  1. If there's an auto-matched state AND we have a license for it → show it.
   *  2. If only one license saved → show that one.
   *  3. Otherwise → show count.  */
  const displayLicense = useMemo((): StateLicense | null => {
    if (autoAbbr && licenseMap[autoAbbr] !== undefined) {
      return (
        licenses.find((l) => l.stateAbbr === autoAbbr) ?? null
      );
    }
    const saved = licenses.filter((l) => l.licenseNumber);
    if (saved.length === 1) return saved[0];
    return null;
  }, [autoAbbr, licenseMap, licenses]);

  const isAutoMatched = !!autoAbbr && displayLicense?.stateAbbr === autoAbbr;
  // ──────────────────────────────────────────────────────────────────

  const saveMut = useMutation({
    mutationFn: ({ abbr, name, number }: { abbr: string; name: string; number: string }) =>
      upsertStateLicense(abbr, name, number),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["state-licenses"] });
      setEditingAbbr(null);
      toast({ title: "License saved" });
    },
    onError: () => toast({ title: "Failed to save", variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (abbr: string) => deleteStateLicense(abbr),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["state-licenses"] });
      toast({ title: "License removed" });
    },
    onError: () => toast({ title: "Failed to remove", variant: "destructive" }),
  });

  const filteredStates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return US_STATES;
    return US_STATES.filter(
      (s) =>
        s.abbr.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q),
    );
  }, [search]);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchRef.current?.focus(), 50);
    } else {
      setSearch("");
      setEditingAbbr(null);
    }
  }, [open]);

  const savedCount = licenses.length;
  const savedLicenses = licenses.slice().sort((a, b) => a.stateAbbr.localeCompare(b.stateAbbr));

  const startEdit = (abbr: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingAbbr(abbr);
    setEditDraft(licenseMap[abbr] ?? "");
  };

  const saveEdit = (abbr: string, name: string) => {
    saveMut.mutate({ abbr, name, number: editDraft });
  };

  const autoStateName = autoAbbr
    ? (US_STATES.find((s) => s.abbr === autoAbbr)?.name ?? autoAbbr)
    : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "group flex items-center gap-2.5 rounded-lg border px-3 py-1.5 transition-all text-right",
            isAutoMatched
              ? "border-emerald-500/50 bg-emerald-50/60 dark:bg-emerald-950/30 hover:border-emerald-500/80"
              : "border-border bg-card hover:border-primary/40 hover:shadow-sm",
          )}
        >
          {/* Icon — glows emerald when auto-matched */}
          <Shield
            className={cn(
              "w-4 h-4 flex-shrink-0",
              isAutoMatched
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-primary",
            )}
          />

          {savedCount === 0 ? (
            <span className="text-sm text-muted-foreground italic">Add state licenses</span>

          ) : displayLicense ? (
            <div className="text-right">
              {/* State label row */}
              <div className="flex items-center justify-end gap-1.5">
                {isAutoMatched && (
                  <Zap className="w-3 h-3 text-emerald-500 flex-shrink-0" />
                )}
                <span
                  className={cn(
                    "text-[11px] uppercase tracking-widest font-bold leading-none",
                    isAutoMatched
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-muted-foreground",
                  )}
                >
                  {displayLicense.stateAbbr}
                </span>
              </div>
              {/* License number */}
              {displayLicense.licenseNumber ? (
                <div className="text-sm font-extrabold text-foreground tracking-wider tabular-nums leading-tight mt-0.5">
                  {displayLicense.licenseNumber}
                </div>
              ) : (
                <div className="text-[11px] italic text-muted-foreground mt-0.5">No # yet</div>
              )}
            </div>

          ) : (
            /* Multiple licenses, no auto-match */
            <div className="text-right">
              <div className="text-[11px] uppercase tracking-wide font-bold text-muted-foreground leading-none">
                Licensed in
              </div>
              <div className="text-sm font-extrabold text-foreground leading-tight mt-0.5">
                {savedCount} states
              </div>
            </div>
          )}

          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground opacity-60 group-hover:opacity-100 transition-opacity flex-shrink-0" />
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-96 p-0" sideOffset={6}>
        {/* Header */}
        <div className="border-b px-4 py-3 bg-muted/30">
          <div className="flex items-center gap-2 mb-2.5">
            <Shield className="w-4 h-4 text-primary" />
            <p className="text-sm font-semibold text-foreground">State Insurance Licenses</p>
            {savedCount > 0 && (
              <span className="ml-auto text-xs text-muted-foreground">
                {savedCount} saved
              </span>
            )}
          </div>

          {/* Auto-match banner */}
          {autoAbbr && (
            <div
              className={cn(
                "mb-2.5 flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs",
                licenseMap[autoAbbr] !== undefined
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300"
                  : "bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300",
              )}
            >
              <Zap className="w-3.5 h-3.5 flex-shrink-0" />
              {licenseMap[autoAbbr] !== undefined ? (
                <span>
                  Auto-matched to <strong>{autoStateName}</strong> based on your lead
                </span>
              ) : (
                <span>
                  Lead is in <strong>{autoStateName}</strong> — no license saved yet
                </span>
              )}
            </div>
          )}

          <Input
            ref={searchRef}
            placeholder="Search by state name or abbreviation…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 text-sm"
          />
        </div>

        {/* Saved licenses pinned at top when no search active */}
        {!search && savedCount > 0 && (
          <div className="border-b bg-emerald-50/50 dark:bg-emerald-950/20">
            {savedLicenses.map((lic) => {
              const state = US_STATES.find((s) => s.abbr === lic.stateAbbr);
              const isEditing = editingAbbr === lic.stateAbbr;
              const isActive = isAutoMatched && lic.stateAbbr === autoAbbr;
              return (
                <div
                  key={lic.stateAbbr}
                  className={cn(
                    "px-4 py-2.5 border-b last:border-0",
                    isActive && "bg-emerald-100/60 dark:bg-emerald-900/20",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        {isActive && <Zap className="w-3 h-3 text-emerald-500 flex-shrink-0" />}
                        <div className="text-[11px] text-muted-foreground uppercase tracking-wide font-bold">
                          {state?.name ?? lic.stateAbbr}
                        </div>
                      </div>
                      {!isEditing && (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-base font-extrabold tracking-wider tabular-nums text-foreground leading-tight">
                            {lic.licenseNumber}
                          </span>
                          <CopyLicenseButton number={lic.licenseNumber} />
                        </div>
                      )}
                    </div>
                    {!isEditing && (
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          type="button"
                          onClick={(e) => startEdit(lic.stateAbbr, e)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                          title="Edit"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMut.mutate(lic.stateAbbr)}
                          disabled={deleteMut.isPending}
                          className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                          title="Remove"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  {isEditing && (
                    <div className="mt-2 flex items-center gap-1.5">
                      <Input
                        autoFocus
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveEdit(lic.stateAbbr, state?.name ?? lic.stateAbbr);
                          if (e.key === "Escape") setEditingAbbr(null);
                        }}
                        placeholder="License number…"
                        className="h-8 text-sm font-mono flex-1"
                      />
                      <Button
                        size="icon"
                        className="h-8 w-8 flex-shrink-0"
                        onClick={() => saveEdit(lic.stateAbbr, state?.name ?? lic.stateAbbr)}
                        disabled={saveMut.isPending}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 flex-shrink-0"
                        onClick={() => setEditingAbbr(null)}
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* All states list */}
        <div className="overflow-y-auto max-h-60">
          {filteredStates.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">No states match</p>
          ) : (
            filteredStates.map((state) => {
              const saved = licenseMap[state.abbr];
              const isEditing = editingAbbr === state.abbr;
              const isActive = autoAbbr === state.abbr;
              if (!search && saved) return null;

              return (
                <div
                  key={state.abbr}
                  className={cn(
                    "px-4 py-2 border-b last:border-0",
                    isActive && !saved && "bg-amber-50/60 dark:bg-amber-950/20",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-muted-foreground w-7 flex-shrink-0">
                      {state.abbr}
                    </span>
                    <span className="flex-1 text-sm text-foreground truncate">
                      {state.name}
                      {isActive && !saved && (
                        <span className="ml-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wide">
                          · lead's state
                        </span>
                      )}
                    </span>

                    {search && saved && !isEditing && (
                      <div className="flex items-center gap-1 mr-1">
                        <span className="text-sm font-bold font-mono tracking-wider text-foreground">
                          {saved}
                        </span>
                        <CopyLicenseButton number={saved} />
                      </div>
                    )}

                    {saved && !isEditing && (
                      <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                    )}

                    {!isEditing && (
                      <button
                        type="button"
                        onClick={(e) => startEdit(state.abbr, e)}
                        className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
                        title={saved ? "Edit license number" : "Add license number"}
                      >
                        {saved ? <Pencil className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      </button>
                    )}
                    {saved && !isEditing && (
                      <button
                        type="button"
                        onClick={() => deleteMut.mutate(state.abbr)}
                        disabled={deleteMut.isPending}
                        className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors flex-shrink-0"
                        title="Remove license"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {isEditing && (
                    <div className="mt-2 flex items-center gap-1.5">
                      <Input
                        autoFocus
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveEdit(state.abbr, state.name);
                          if (e.key === "Escape") setEditingAbbr(null);
                        }}
                        placeholder="License number…"
                        className="h-8 text-sm font-mono flex-1"
                      />
                      <Button
                        size="icon"
                        className="h-8 w-8 flex-shrink-0"
                        onClick={() => saveEdit(state.abbr, state.name)}
                        disabled={saveMut.isPending}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 flex-shrink-0"
                        onClick={() => setEditingAbbr(null)}
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
