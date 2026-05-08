import { useState, useMemo, useRef, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, ChevronDown, Check, X, Pencil, Plus, Trash2 } from "lucide-react";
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

export function StateLicenseSelector() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedAbbr, setSelectedAbbr] = useState<string | null>(null);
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

  const selectedState = selectedAbbr
    ? US_STATES.find((s) => s.abbr === selectedAbbr)
    : null;
  const savedCount = licenses.length;

  const startEdit = (abbr: string) => {
    setEditingAbbr(abbr);
    setEditDraft(licenseMap[abbr] ?? "");
  };

  const saveEdit = (abbr: string, name: string) => {
    saveMut.mutate({ abbr, name, number: editDraft });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group flex items-center gap-1.5 hover:opacity-80 transition-opacity text-right"
        >
          <Shield className="w-3.5 h-3.5 text-primary flex-shrink-0" />
          {savedCount === 0 ? (
            <span className="text-sm text-muted-foreground italic">Add state licenses</span>
          ) : selectedState ? (
            <div className="text-right">
              <div className="text-xs text-muted-foreground font-medium">{selectedState.name}</div>
              <div className="text-sm font-bold text-foreground tracking-wide font-mono">
                {licenseMap[selectedState.abbr] || <span className="italic font-normal text-muted-foreground">No # yet</span>}
              </div>
            </div>
          ) : (
            <span className="text-sm font-medium text-foreground">
              {savedCount} state license{savedCount !== 1 ? "s" : ""}
            </span>
          )}
          <ChevronDown className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 p-0" sideOffset={6}>
        <div className="border-b px-3 py-2.5">
          <p className="text-xs font-semibold text-foreground mb-2">State Insurance Licenses</p>
          <Input
            ref={searchRef}
            placeholder="Search state name or abbreviation…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 text-sm"
          />
        </div>

        <div className="overflow-y-auto max-h-72">
          {filteredStates.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">No states match</p>
          ) : (
            filteredStates.map((state) => {
              const saved = licenseMap[state.abbr];
              const isEditing = editingAbbr === state.abbr;
              const isSelected = selectedAbbr === state.abbr;

              return (
                <div
                  key={state.abbr}
                  className={cn(
                    "px-3 py-2 border-b last:border-0 text-sm",
                    isSelected && "bg-primary/5",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="flex-1 text-left flex items-center gap-2 min-w-0"
                      onClick={() => setSelectedAbbr(isSelected ? null : state.abbr)}
                    >
                      <span className="font-mono text-xs font-bold text-muted-foreground w-6 flex-shrink-0">
                        {state.abbr}
                      </span>
                      <span className="truncate text-foreground">{state.name}</span>
                      {saved && (
                        <Check className="w-3 h-3 text-emerald-500 flex-shrink-0" />
                      )}
                    </button>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => startEdit(state.abbr)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                          title="Edit license number"
                        >
                          {saved ? <Pencil className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        </button>
                      )}
                      {saved && !isEditing && (
                        <button
                          type="button"
                          onClick={() => deleteMut.mutate(state.abbr)}
                          disabled={deleteMut.isPending}
                          className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                          title="Remove license"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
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
                        className="h-7 text-xs font-mono flex-1"
                      />
                      <Button
                        size="icon"
                        className="h-7 w-7 flex-shrink-0"
                        onClick={() => saveEdit(state.abbr, state.name)}
                        disabled={saveMut.isPending}
                      >
                        <Check className="w-3 h-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 flex-shrink-0"
                        onClick={() => setEditingAbbr(null)}
                      >
                        <X className="w-3 h-3" />
                      </Button>
                    </div>
                  )}

                  {isSelected && saved && !isEditing && (
                    <div className="mt-1 ml-8 text-xs font-mono text-foreground font-medium">
                      {saved}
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
