import { useState, useMemo, useRef, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, ChevronDown, Check, X, Pencil, Plus, Trash2, Copy, CheckCheck } from "lucide-react";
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

  const startEdit = (abbr: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingAbbr(abbr);
    setEditDraft(licenseMap[abbr] ?? "");
  };

  const saveEdit = (abbr: string, name: string) => {
    saveMut.mutate({ abbr, name, number: editDraft });
  };

  // Saved licenses sorted alphabetically for the trigger summary
  const savedLicenses = licenses.slice().sort((a, b) => a.stateAbbr.localeCompare(b.stateAbbr));
  const firstSaved = savedLicenses[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 hover:border-primary/40 hover:shadow-sm transition-all text-right"
        >
          <Shield className="w-4 h-4 text-primary flex-shrink-0" />
          {savedCount === 0 ? (
            <span className="text-sm text-muted-foreground italic">Add state licenses</span>
          ) : savedCount === 1 && firstSaved ? (
            <div className="text-right">
              <div className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">
                {firstSaved.stateAbbr} License
              </div>
              <div className="text-base font-extrabold text-foreground tracking-widest font-mono leading-tight">
                {firstSaved.licenseNumber || <span className="italic font-normal text-muted-foreground text-sm">No # yet</span>}
              </div>
            </div>
          ) : (
            <div className="text-right">
              <div className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">
                Licensed in
              </div>
              <div className="text-base font-extrabold text-foreground leading-tight">
                {savedCount} states
              </div>
            </div>
          )}
          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground opacity-60 group-hover:opacity-100 transition-opacity" />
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
              return (
                <div key={lic.stateAbbr} className="px-4 py-2.5 border-b last:border-0">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">
                        {state?.name ?? lic.stateAbbr}
                      </div>
                      {!isEditing && (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-base font-extrabold font-mono tracking-widest text-foreground leading-tight">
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
              // In saved section (no search), skip states already shown above
              if (!search && saved) return null;

              return (
                <div
                  key={state.abbr}
                  className="px-4 py-2 border-b last:border-0"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-muted-foreground w-7 flex-shrink-0">
                      {state.abbr}
                    </span>
                    <span className="flex-1 text-sm text-foreground truncate">{state.name}</span>

                    {/* When searching and state has a license, show number + copy inline */}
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
