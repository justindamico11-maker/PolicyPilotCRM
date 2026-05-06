import { useEffect, useState, useRef, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { Plus, Trash2, Upload, Users, User as UserIcon, FileText, Sparkles, Trash, ChevronDown, ChevronRight, Phone, Save, Copy, Check, Star, GripVertical, Move, X as XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type Script = {
  id: string;
  name: string;
  content: string;
  ownerUserId: string;
  scope: "personal" | "team";
  category?: string;
  isPrimary?: boolean;
  createdAt: string;
  updatedAt: string;
};

const CATEGORY_LABELS: Record<string, string> = {
  general: "General",
  fresh_outreach: "Fresh Outreach",
  aged_outreach: "Aged Outreach",
  auto_reply_system: "Auto-Reply System",
};

const SCRIPTS_KEY = ["scripts"] as const;

async function fetchScripts(): Promise<Script[]> {
  return customFetch<Script[]>(`/api/scripts`);
}

export default function ScriptsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: scripts = [], isLoading } = useQuery({
    queryKey: SCRIPTS_KEY,
    queryFn: fetchScripts,
  });

  // Per-user ordering of the top-level "main script" tabs. Returned as a
  // string[] in the user's preferred order; missing categories fall back
  // to the built-in default order below.
  const { data: savedCategoryOrder = [] } = useQuery({
    queryKey: ["scripts", "category-order"],
    queryFn: () => customFetch<string[]>(`/api/scripts/category-order`),
  });

  const [editing, setEditing] = useState<Script | null>(null);
  const [creating, setCreating] = useState<false | { defaultCategory: string }>(false);
  const [importing, setImporting] = useState(false);
  // When true, drag handles appear on every script row and every
  // category-group header so the user can rearrange both the rows
  // within a category and the categories themselves. Off by default
  // so accidental drags don't disrupt the page.
  const [rearranging, setRearranging] = useState(false);

  const refresh = () => qc.invalidateQueries({ queryKey: SCRIPTS_KEY });
  const refreshCategoryOrder = () =>
    qc.invalidateQueries({ queryKey: ["scripts", "category-order"] });

  const del = useMutation({
    mutationFn: (id: string) =>
      customFetch(`/api/scripts/${id}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast({ title: "Script deleted" }); },
    onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
  });

  // Drag-and-drop reorder. We track which row is being dragged and which
  // group it started in so we can reject cross-group drops (the API
  // requires the reordered ids to all share a category).
  const [drag, setDrag] = useState<{ id: string; groupKey: string } | null>(null);
  // Separate drag state for top-level category groups so script-row
  // drags don't get confused with category-tab drags.
  const [groupDrag, setGroupDrag] = useState<string | null>(null);
  const reorderMut = useMutation({
    mutationFn: (ids: string[]) =>
      customFetch(`/api/scripts/reorder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      }),
    onSuccess: () => refresh(),
    onError: (e: unknown) => {
      const msg = e instanceof Error ? e.message : "Reorder failed";
      toast({ title: msg, variant: "destructive" });
      refresh();
    },
  });
  const categoryOrderMut = useMutation({
    mutationFn: (categories: string[]) =>
      customFetch(`/api/scripts/category-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categories }),
      }),
    onSuccess: () => refreshCategoryOrder(),
    onError: (e: unknown) => {
      const msg = e instanceof Error ? e.message : "Couldn't save tab order";
      toast({ title: msg, variant: "destructive" });
      refreshCategoryOrder();
    },
  });
  function reorderWithinGroup(
    groupKey: string,
    items: Script[],
    fromId: string,
    toId: string,
  ) {
    if (fromId === toId) return;
    const fromIdx = items.findIndex((s) => s.id === fromId);
    const toIdx = items.findIndex((s) => s.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = items.slice();
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved!);
    reorderMut.mutate(next.map((s) => s.id));
    void groupKey;
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Call Scripts</h1>
          <p className="text-sm text-muted-foreground">
            Scripts your AI coach uses to suggest responses during live calls.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setImporting(true)}>
            <Sparkles className="w-4 h-4 mr-2" /> Upload Doc (AI Split)
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              const raw = window.prompt(
                "Name your new script category (e.g. \"Final Expense\", \"Voicemail\"):",
              );
              const name = raw?.trim();
              if (!name) return;
              // Open the editor pre-tagged with the new custom category.
              // The category becomes "real" once the first script in it is
              // saved — there's no separate "category" table.
              setCreating({ defaultCategory: name });
            }}
          >
            <Plus className="w-4 h-4 mr-2" /> New Category
          </Button>
          <Button
            variant={rearranging ? "default" : "outline"}
            onClick={() => setRearranging((r) => !r)}
            title={
              rearranging
                ? "Click to lock — drag handles will hide"
                : "Click to unlock drag handles for reordering"
            }
          >
            {rearranging ? (
              <><XIcon className="w-4 h-4 mr-2" /> Done Rearranging</>
            ) : (
              <><Move className="w-4 h-4 mr-2" /> Rearrange</>
            )}
          </Button>
          <Button onClick={() => setCreating({ defaultCategory: "fresh_outreach" })}>
            <Plus className="w-4 h-4 mr-2" /> New Script
          </Button>
        </div>
      </div>
      {rearranging && (
        <div className="mb-3 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
          Rearrange mode is on. Drag the grip on a script to reorder it
          within its group, or drag the grip on a category tab header to
          move the whole tab. Click <strong>Done Rearranging</strong> when
          you're finished.
        </div>
      )}

      {isLoading ? (
        <div className="text-center text-muted-foreground py-12">Loading…</div>
      ) : scripts.length === 0 ? (
        <div className="text-center py-16 bg-card border rounded-xl">
          <FileText className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-muted-foreground mb-4">No scripts yet.</p>
          <Button onClick={() => setCreating({ defaultCategory: "fresh_outreach" })}>
            <Plus className="w-4 h-4 mr-2" /> Create your first script
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
            <Phone className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              All scripts below are live in the AI call coach — they'll show up
              when you start a coached call.
            </span>
          </div>
          {(() => {
            // All custom (non-built-in) categories currently in use. Passed
            // to the editors so the Category dropdown remembers them
            // instead of forcing the user to re-type the name every time
            // they add another script to the same group.
            const BUILT_IN = new Set([
              "fresh_outreach",
              "aged_outreach",
              "auto_reply_system",
              "general",
            ]);
            const knownCustomCategories = Array.from(
              new Set(
                scripts
                  .map((s) => s.category)
                  .filter((c): c is string => !!c && !BUILT_IN.has(c)),
              ),
            ).sort((a, b) => a.localeCompare(b));
            // A group is reorderable when every script in it shares the
            // same category (the API requires this). Objection scripts
            // are gathered by name prefix across categories, so they're
            // not reorderable today. Drag handles only show when the
            // user has explicitly turned on Rearrange mode, to avoid
            // accidental drags during normal use.
            const renderRow = (
              s: Script,
              groupKey: string,
              groupItems: Script[],
              reorderable: boolean,
            ) => (
              <ScriptRow
                key={s.id}
                script={s}
                knownCustomCategories={knownCustomCategories}
                draggable={rearranging && reorderable}
                isDragging={drag?.id === s.id}
                onDragStartRow={() => setDrag({ id: s.id, groupKey })}
                onDragEndRow={() => setDrag(null)}
                onDropOnRow={() => {
                  if (!drag) return;
                  if (drag.groupKey !== groupKey) {
                    toast({
                      title: "Drag scripts within the same category only",
                      variant: "destructive",
                    });
                    setDrag(null);
                    return;
                  }
                  reorderWithinGroup(groupKey, groupItems, drag.id, s.id);
                  setDrag(null);
                }}
                onDelete={() => {
                  if (confirm(`Delete "${s.name}"?`)) del.mutate(s.id);
                }}
                onSaved={refresh}
              />
            );
            // Bucket every script into exactly one group. Order of checks
            // matters — objections (by name prefix) win over the script's
            // stored category so a "OBJECTION:" script tagged "general"
            // still lands in Objections.
            // Built-in "main script" tabs that always show, plus any
            // custom categories the agent created. Groups are computed
            // every render from the script list — there's no separate
            // category table. A custom category exists as long as it has
            // at least one script in it.
            const buckets: Record<string, Script[]> = {
              fresh: [],
              aged: [],
              objections: [],
              auto_reply: [],
            };
            // Custom-category bucket, keyed by raw category string.
            const customBuckets = new Map<string, Script[]>();
            // For uncategorized ("general") scripts, infer the bucket from
            // the script name so imports show up in the right group instead
            // of a catch-all "Other" pile. Falls back to Fresh because
            // that's the most common type for outreach.
            const guessBucket = (s: Script): keyof typeof buckets => {
              const n = s.name.toLowerCase();
              if (/auto[\s-]?reply|sms\b|text\s+reply/.test(n)) return "auto_reply";
              if (/\b(aged|equity|old\s*lead)/.test(n)) return "aged";
              return "fresh";
            };
            const BUILT_IN_CATEGORIES = new Set([
              "fresh_outreach",
              "aged_outreach",
              "auto_reply_system",
              "general",
            ]);
            for (const s of scripts) {
              if (/^\s*objection\b/i.test(s.name)) {
                buckets.objections!.push(s);
              } else if (s.category === "fresh_outreach") {
                buckets.fresh!.push(s);
              } else if (s.category === "aged_outreach") {
                buckets.aged!.push(s);
              } else if (s.category === "auto_reply_system") {
                buckets.auto_reply!.push(s);
              } else if (s.category && !BUILT_IN_CATEGORIES.has(s.category)) {
                // Agent-defined custom category — gets its own group.
                const arr = customBuckets.get(s.category) ?? [];
                arr.push(s);
                customBuckets.set(s.category, arr);
              } else {
                buckets[guessBucket(s)]!.push(s);
              }
            }
            const groups: Array<{
              key: string;
              title: string;
              subtitle: string;
              items: Script[];
              defaultOpen?: boolean;
              primaryPicker?: ReactNode;
              addCategory: string;
            }> = [
              {
                key: "fresh",
                title: "Fresh Call Scripts",
                subtitle: "For brand-new leads who haven't been contacted yet.",
                items: buckets.fresh!,
                defaultOpen: true,
                addCategory: "fresh_outreach",
                primaryPicker: (
                  <PrimaryPicker
                    items={buckets.fresh!}
                    label="Main fresh script"
                    onChanged={refresh}
                  />
                ),
              },
              {
                key: "aged",
                title: "Aged Lead Scripts",
                subtitle: "Re-engagement for older leads.",
                items: buckets.aged!,
                addCategory: "aged_outreach",
                primaryPicker: (
                  <PrimaryPicker
                    items={buckets.aged!}
                    label="Main aged script"
                    onChanged={refresh}
                  />
                ),
              },
              {
                key: "objections",
                title: "Objection Rebuttals",
                subtitle: "Click to reveal every objection script. Each one still opens for editing.",
                items: buckets.objections!,
                addCategory: "general",
              },
              {
                key: "auto_reply",
                title: "Auto-Reply System Prompts",
                subtitle: "Used by the AI to auto-reply to inbound texts.",
                items: buckets.auto_reply!,
                addCategory: "auto_reply_system",
              },
              // Custom categories appear after the built-ins, alphabetised
              // (then re-sorted below by the saved per-user order).
              ...Array.from(customBuckets.entries())
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([cat, items]) => ({
                  key: `custom:${cat}`,
                  title: cat,
                  subtitle: "Custom category — your own script group.",
                  items,
                  addCategory: cat,
                  primaryPicker: (
                    <PrimaryPicker
                      items={items}
                      label="Main script"
                      onChanged={refresh}
                    />
                  ),
                })),
            ];
            // Apply the user's saved category order. Each group's
            // `addCategory` is the canonical category string the saved
            // order references; categories not in the saved order keep
            // the built-in default ordering after the saved ones.
            if (savedCategoryOrder.length > 0) {
              const orderIdx = new Map(
                savedCategoryOrder.map((c, i) => [c, i] as const),
              );
              groups.sort((a, b) => {
                const ai = orderIdx.has(a.addCategory)
                  ? orderIdx.get(a.addCategory)!
                  : Number.POSITIVE_INFINITY;
                const bi = orderIdx.has(b.addCategory)
                  ? orderIdx.get(b.addCategory)!
                  : Number.POSITIVE_INFINITY;
                return ai - bi;
              });
            }
            // Helper used by the category drag-and-drop: persist the new
            // tab order computed from a from→to swap of category keys.
            const handleGroupDrop = (fromCat: string, toCat: string) => {
              if (fromCat === toCat) return;
              const cats = groups.map((g) => g.addCategory);
              const fromIdx = cats.indexOf(fromCat);
              const toIdx = cats.indexOf(toCat);
              if (fromIdx < 0 || toIdx < 0) return;
              const next = cats.slice();
              const [moved] = next.splice(fromIdx, 1);
              next.splice(toIdx, 0, moved!);
              categoryOrderMut.mutate(next);
            };
            return (
              <>
                {groups.map((g) => (
                  <CategoryGroup
                    key={g.key}
                    title={g.title}
                    subtitle={g.subtitle}
                    count={g.items.length}
                    defaultOpen={g.defaultOpen}
                    primaryPicker={g.primaryPicker}
                    onAdd={() =>
                      setCreating({ defaultCategory: g.addCategory })
                    }
                    draggable={rearranging}
                    isDragging={groupDrag === g.addCategory}
                    onDragStartGroup={() => setGroupDrag(g.addCategory)}
                    onDragEndGroup={() => setGroupDrag(null)}
                    onDropOnGroup={() => {
                      if (!groupDrag) return;
                      handleGroupDrop(groupDrag, g.addCategory);
                      setGroupDrag(null);
                    }}
                  >
                    {g.items.length === 0 ? (
                      <div className="text-xs text-muted-foreground italic px-3 py-3 text-center">
                        No scripts in this category yet — click + to add one.
                      </div>
                    ) : (
                      (() => {
                        // Reorderable when every row in the group shares a
                        // single category (e.g. fresh, aged, custom). The
                        // Objections bucket mixes categories so it's
                        // intentionally drag-disabled.
                        const cats = new Set(
                          g.items.map((s) => s.category ?? "general"),
                        );
                        const reorderable = cats.size === 1;
                        return g.items.map((s) =>
                          renderRow(s, g.key, g.items, reorderable),
                        );
                      })()
                    )}
                  </CategoryGroup>
                ))}
              </>
            );
          })()}
        </div>
      )}

      {(creating || editing) && (
        <ScriptEditor
          script={editing}
          defaultCategory={creating ? creating.defaultCategory : undefined}
          knownCustomCategories={Array.from(
            new Set(
              scripts
                .map((s) => s.category)
                .filter(
                  (c): c is string =>
                    !!c &&
                    ![
                      "fresh_outreach",
                      "aged_outreach",
                      "auto_reply_system",
                      "general",
                    ].includes(c),
                ),
            ),
          ).sort((a, b) => a.localeCompare(b))}
          onClose={() => { setCreating(false); setEditing(null); }}
          onSaved={() => { refresh(); setCreating(false); setEditing(null); }}
        />
      )}

      {importing && (
        <BulkImportDialog
          onClose={() => setImporting(false)}
          onSaved={(n) => {
            refresh();
            setImporting(false);
            toast({ title: `Imported ${n} script${n === 1 ? "" : "s"}` });
          }}
        />
      )}
    </div>
  );
}

/**
 * Collapsible group that bundles a set of related scripts under one header
 * (e.g. all Fresh Call scripts, all Aged Lead scripts, all Objection
 * rebuttals). Clicking the header reveals every row; each row still expands
 * individually for inline editing. Defaults to closed unless `defaultOpen`
 * is set so the page stays scannable when an agent has many scripts.
 */
function CategoryGroup({
  title,
  subtitle,
  count,
  defaultOpen,
  primaryPicker,
  onAdd,
  draggable = false,
  isDragging = false,
  onDragStartGroup,
  onDragEndGroup,
  onDropOnGroup,
  children,
}: {
  title: string;
  subtitle: string;
  count: number;
  defaultOpen?: boolean;
  /** Optional dropdown rendered in the header that lets the agent pick the
   *  "main" script for this category — used for Fresh Call & Aged Mortgage. */
  primaryPicker?: ReactNode;
  /** Optional "+" button rendered in the header that opens the editor
   *  pre-tagged with this category. */
  onAdd?: () => void;
  /** Top-level rearrange mode: when true, render a grip handle on the
   *  header so the user can drag the whole tab to reorder it. */
  draggable?: boolean;
  isDragging?: boolean;
  onDragStartGroup?: () => void;
  onDragEndGroup?: () => void;
  onDropOnGroup?: () => void;
  children: ReactNode;
}) {
  // Auto-open the group when it has no scripts so the inline empty-state
  // hint and "+" button are immediately visible.
  const [open, setOpen] = useState(!!defaultOpen || count === 0);
  return (
    <div
      className={`bg-card border rounded-xl overflow-hidden transition-opacity ${
        isDragging ? "opacity-40" : ""
      }`}
      onDragOver={(e) => {
        if (!draggable) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }}
      onDrop={(e) => {
        if (!draggable) return;
        e.preventDefault();
        onDropOnGroup?.();
      }}
    >
      <div className="w-full flex items-center gap-2 hover:bg-muted/40 transition-colors">
        {draggable && (
          <button
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", title);
              onDragStartGroup?.();
            }}
            onDragEnd={() => onDragEndGroup?.()}
            onClick={(e) => e.stopPropagation()}
            className="pl-2 pr-1 py-3 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing"
            title="Drag to reorder this category"
            aria-label="Drag to reorder this category"
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-3 px-4 py-3 text-left flex-1 min-w-0"
        >
          {open ? (
            <ChevronDown className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-foreground">{title}</h3>
              <Badge variant="secondary" className="text-[10px]">{count}</Badge>
              <Badge
                variant="outline"
                className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
              >
                <Phone className="w-2.5 h-2.5 mr-1" /> Live-call ready
              </Badge>
            </div>
            {!open && (
              <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
            )}
          </div>
        </button>
        {primaryPicker && (
          <div className="py-2 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
            {primaryPicker}
          </div>
        )}
        {onAdd && (
          <div className="pr-3 py-2 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
            <Button
              size="sm"
              variant="outline"
              onClick={onAdd}
              className="h-8 text-xs"
              title={`Add a new script to ${title}`}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Add
            </Button>
          </div>
        )}
      </div>
      {open && (
        <div className="border-t bg-muted/10 p-2 space-y-2">
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Header-mounted dropdown that lets the agent pick which script in a given
 * category is the "primary" / default — the one auto-selected when starting
 * an AI-coached call. Persists to /api/scripts/:id/primary which atomically
 * unsets the flag on every other script in the same category.
 */
function PrimaryPicker({
  items,
  label,
  onChanged,
}: {
  items: Script[];
  label: string;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const current = items.find((s) => s.isPrimary);
  const setPrimary = useMutation({
    mutationFn: (id: string) =>
      customFetch(`/api/scripts/${id}/primary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primary: true }),
      }),
    onSuccess: () => {
      toast({ title: "Primary script updated" });
      onChanged();
    },
    onError: (e: unknown) => {
      const msg = e instanceof Error ? e.message : "Failed to set primary";
      toast({ title: msg, variant: "destructive" });
    },
  });
  return (
    <div className="flex items-center gap-2">
      <Label className="text-[10px] text-muted-foreground hidden sm:inline">
        {label}
      </Label>
      <Select
        value={current?.id ?? ""}
        onValueChange={(v) => setPrimary.mutate(v)}
        disabled={setPrimary.isPending || items.length === 0}
      >
        <SelectTrigger className="h-8 text-xs min-w-[180px] max-w-[260px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <Star className={cn(
              "w-3 h-3 flex-shrink-0",
              current ? "text-amber-500 fill-amber-400" : "text-muted-foreground",
            )} />
            <SelectValue placeholder="Choose primary…" />
          </div>
        </SelectTrigger>
        <SelectContent>
          {items.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              <span className="truncate">{s.name}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type ParsedScript = {
  name: string;
  content: string;
  category: string;
  selected: boolean;
  scope: "personal" | "team";
};

/**
 * Expandable script card — shows the full content (no clamping) and lets
 * the agent edit name, category, scope, and content inline without
 * leaving the page. Saves via PUT /api/scripts/:id.
 *
 * Every script here works with the AI live call coach, so the header
 * shows a small "Live-call ready" badge as a reminder.
 */
function ScriptRow({
  script,
  knownCustomCategories,
  draggable = false,
  isDragging = false,
  onDragStartRow,
  onDragEndRow,
  onDropOnRow,
  onDelete,
  onSaved,
}: {
  script: Script;
  /** Custom categories already used elsewhere — surfaced as picker
   *  options so the user doesn't have to re-type the name. */
  knownCustomCategories: string[];
  /** When true, render a drag handle and wire HTML5 DnD events so the
   *  parent can reorder rows within the group. */
  draggable?: boolean;
  isDragging?: boolean;
  onDragStartRow?: () => void;
  onDragEndRow?: () => void;
  onDropOnRow?: () => void;
  onDelete: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [name, setName] = useState(script.name);
  const [content, setContent] = useState(script.content);
  const [scope, setScope] = useState<"personal" | "team">(script.scope);
  const [category, setCategory] = useState(script.category ?? "general");

  // Reset local edits when the underlying row refreshes (after a save).
  useEffect(() => {
    setName(script.name);
    setContent(script.content);
    setScope(script.scope);
    setCategory(script.category ?? "general");
  }, [script.id, script.name, script.content, script.scope, script.category]);

  const dirty =
    name !== script.name ||
    content !== script.content ||
    scope !== script.scope ||
    (category ?? "general") !== (script.category ?? "general");

  const saveMut = useMutation({
    mutationFn: () =>
      customFetch(`/api/scripts/${script.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, content, scope, category }),
      }),
    onSuccess: () => {
      toast({ title: "Saved" });
      onSaved();
    },
    onError: (e: unknown) => {
      const msg = e instanceof Error ? e.message : "Save failed";
      toast({ title: msg, variant: "destructive" });
    },
  });

  return (
    <div
      className={`bg-card border rounded-xl overflow-hidden transition-opacity ${
        isDragging ? "opacity-40" : ""
      }`}
      // Row-level drop target: the user can drop on the header *or* on
      // the expanded body and it'll insert before this row.
      onDragOver={(e) => {
        if (!draggable) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }}
      onDrop={(e) => {
        if (!draggable) return;
        e.preventDefault();
        onDropOnRow?.();
      }}
    >
      {/* Header — click anywhere to expand; trash button on the right deletes */}
      <div className="w-full flex items-center gap-2 pr-2 hover:bg-muted/40 transition-colors">
        {draggable && (
          <button
            type="button"
            // The handle is the only draggable element so the rest of the
            // row stays clickable for expand/collapse without surprise
            // drags. We stop propagation so clicking the grip doesn't
            // also toggle the row open.
            draggable
            onDragStart={(e) => {
              // Required for Firefox to actually start the drag.
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", script.id);
              onDragStartRow?.();
            }}
            onDragEnd={() => onDragEndRow?.()}
            onClick={(e) => e.stopPropagation()}
            className="pl-2 pr-1 py-3 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing"
            title="Drag to reorder"
            aria-label="Drag to reorder"
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-3 px-4 py-3 text-left flex-1 min-w-0"
        >
          {open ? (
            <ChevronDown className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-foreground truncate">{script.name}</h3>
              <Badge
                variant={script.scope === "team" ? "default" : "secondary"}
                className="text-[10px]"
              >
                {script.scope === "team" ? (
                  <><Users className="w-3 h-3 mr-1" /> Team</>
                ) : (
                  <><UserIcon className="w-3 h-3 mr-1" /> Personal</>
                )}
              </Badge>
              {script.category && script.category !== "general" && (
                <Badge variant="outline" className="text-[10px]">
                  {CATEGORY_LABELS[script.category] ?? script.category}
                </Badge>
              )}
              <Badge
                variant="outline"
                className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
              >
                <Phone className="w-2.5 h-2.5 mr-1" /> Live-call ready
              </Badge>
              {script.isPrimary && (
                <Badge
                  variant="outline"
                  className="text-[10px] bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                >
                  <Star className="w-2.5 h-2.5 mr-1 fill-current" /> Primary
                </Badge>
              )}
            </div>
            {!open && (
              <p className="text-xs text-muted-foreground mt-1 truncate">
                {script.content?.split("\n")[0] || <em>(empty)</em>}
              </p>
            )}
          </div>
          <span className="text-[10px] text-muted-foreground flex-shrink-0">
            {new Date(script.updatedAt).toLocaleDateString()}
          </span>
        </button>
        <Button
          size="sm"
          variant="ghost"
          onClick={async (e) => {
            e.stopPropagation();
            try {
              await navigator.clipboard.writeText(script.content ?? "");
              setCopied(true);
              toast({ title: "Script copied to clipboard" });
              setTimeout(() => setCopied(false), 1500);
            } catch {
              toast({ title: "Couldn't copy", variant: "destructive" });
            }
          }}
          title="Copy full script"
          className="flex-shrink-0"
        >
          {copied ? (
            <Check className="w-4 h-4 text-emerald-600" />
          ) : (
            <Copy className="w-4 h-4 text-muted-foreground" />
          )}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          title="Delete script"
          className="flex-shrink-0"
        >
          <Trash2 className="w-4 h-4 text-destructive" />
        </Button>
      </div>

      {/* Inline editor — shown when expanded */}
      {open && (
        <div className="border-t px-4 py-4 space-y-3 bg-muted/20">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <Label className="text-xs text-muted-foreground">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Visibility</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as "personal" | "team")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="personal">Personal</SelectItem>
                  <SelectItem value="team">Team</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Category</Label>
            <CategoryPicker
              value={category}
              knownCustomCategories={knownCustomCategories}
              onChange={setCategory}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <Label className="text-xs text-muted-foreground">Script content</Label>
              <span className="text-[10px] text-muted-foreground">
                Use {"{first_name}"}, {"{mortgage_company}"}, {"{loan_amount}"}, etc. — the coach swaps in real values per lead.
              </span>
            </div>
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={Math.min(20, Math.max(8, content.split("\n").length + 1))}
              className="font-mono text-xs"
            />
          </div>
          <div className="flex justify-between">
            <Button variant="ghost" size="sm" onClick={onDelete}>
              <Trash2 className="w-3.5 h-3.5 mr-1 text-destructive" /> Delete
            </Button>
            <Button
              size="sm"
              onClick={() => saveMut.mutate()}
              disabled={!dirty || !name.trim() || saveMut.isPending}
            >
              <Save className="w-3.5 h-3.5 mr-1" />
              {saveMut.isPending ? "Saving…" : dirty ? "Save changes" : "Saved"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Two-step flow:
 *   1. Pick a Google Doc export (.docx/.pdf/.txt). Backend extracts text
 *      and asks GPT to split it into named scripts.
 *   2. Review the proposed list — uncheck anything you don't want, edit
 *      names, and save them all at once.
 */
function BulkImportDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"file" | "link" | "paste">("file");
  const [link, setLink] = useState("");
  const [pasted, setPasted] = useState("");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parsed, setParsed] = useState<ParsedScript[] | null>(null);
  const [aiUsed, setAiUsed] = useState(true);

  async function runParse(body: FormData) {
    setParsing(true);
    try {
      const result = await customFetch<{
        scripts: Array<{ name: string; content: string; category: string }>;
        aiUsed: boolean;
      }>(`/api/scripts/parse-doc`, { method: "POST", body });
      setAiUsed(result.aiUsed);
      setParsed(
        result.scripts.map((s) => ({ ...s, selected: true, scope: "personal" })),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to parse";
      toast({ title: msg, variant: "destructive" });
    } finally {
      setParsing(false);
    }
  }

  async function handleFile(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    await runParse(fd);
  }

  async function handleLink() {
    const trimmed = link.trim();
    if (!trimmed) return;
    const fd = new FormData();
    fd.append("url", trimmed);
    await runParse(fd);
  }

  async function handlePasted() {
    const trimmed = pasted.trim();
    if (!trimmed) return;
    const fd = new FormData();
    fd.append("text", pasted);
    await runParse(fd);
  }

  async function handleSaveAll() {
    if (!parsed) return;
    const toSave = parsed.filter((p) => p.selected && p.name.trim() && p.content.trim());
    if (toSave.length === 0) {
      toast({ title: "Nothing selected", variant: "destructive" });
      return;
    }
    setSaving(true);
    let ok = 0;
    let failed = 0;
    for (const s of toSave) {
      try {
        await customFetch(`/api/scripts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: s.name.trim(),
            content: s.content,
            scope: s.scope,
            category: s.category,
          }),
        });
        ok++;
      } catch {
        failed++;
      }
    }
    setSaving(false);
    if (failed > 0) {
      toast({
        title: `Saved ${ok}, ${failed} failed`,
        variant: failed === toSave.length ? "destructive" : "default",
      });
    }
    if (ok > 0) onSaved(ok);
  }

  function updateScript(idx: number, patch: Partial<ParsedScript>) {
    setParsed((prev) => prev?.map((s, i) => (i === idx ? { ...s, ...patch } : s)) ?? null);
  }

  function removeScript(idx: number) {
    setParsed((prev) => prev?.filter((_, i) => i !== idx) ?? null);
  }

  const selectedCount = parsed?.filter((p) => p.selected).length ?? 0;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Upload Script Document</DialogTitle>
          <DialogDescription>
            Upload a Google Doc (export as <strong>.docx</strong>, <strong>.pdf</strong>, or <strong>.txt</strong>).
            The AI will split it into individual scripts you can review and save.
          </DialogDescription>
        </DialogHeader>

        {!parsed ? (
          <div className="py-6 space-y-4">
            {/* Pick between uploading a file and pasting a Google Doc link. */}
            <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs w-fit mx-auto">
              <button
                type="button"
                onClick={() => setMode("file")}
                className={cn(
                  "px-3 py-1.5 rounded-md transition-colors",
                  mode === "file"
                    ? "bg-background text-foreground shadow-sm font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Upload file
              </button>
              <button
                type="button"
                onClick={() => setMode("link")}
                className={cn(
                  "px-3 py-1.5 rounded-md transition-colors",
                  mode === "link"
                    ? "bg-background text-foreground shadow-sm font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Paste Google Doc link
              </button>
              <button
                type="button"
                onClick={() => setMode("paste")}
                className={cn(
                  "px-3 py-1.5 rounded-md transition-colors",
                  mode === "paste"
                    ? "bg-background text-foreground shadow-sm font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Paste text
              </button>
            </div>

            {mode === "paste" ? (
              <div className="space-y-3">
                <Label className="text-xs text-muted-foreground">
                  Paste your full script document below — no length limit.
                </Label>
                <Textarea
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder="Paste the entire contents of your script doc here…"
                  className="min-h-[260px] font-mono text-xs"
                  disabled={parsing}
                />
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted-foreground">
                    {pasted.length.toLocaleString()} characters
                  </span>
                  <Button
                    onClick={handlePasted}
                    disabled={parsing || !pasted.trim()}
                  >
                    {parsing ? "Splitting…" : "Split into scripts"}
                  </Button>
                </div>
              </div>
            ) : mode === "file" ? (
              <div className="text-center space-y-3">
                <div
                  onClick={() => !parsing && fileRef.current?.click()}
                  className="border-2 border-dashed rounded-xl p-10 cursor-pointer hover:bg-muted/30 transition-colors"
                >
                  <Upload className="w-10 h-10 mx-auto text-muted-foreground/60 mb-3" />
                  <p className="text-sm font-medium text-foreground">
                    {parsing ? "Reading your document…" : "Click to choose a file"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    .docx, .pdf, .txt · Up to 10 MB
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Tip: in Google Docs, choose <strong>File → Download → Microsoft Word (.docx)</strong>.
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".txt,.pdf,.docx,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                    e.target.value = "";
                  }}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <Label className="text-xs text-muted-foreground">Google Doc URL</Label>
                  <Input
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    placeholder="https://docs.google.com/document/d/…/edit"
                    disabled={parsing}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && link.trim() && !parsing) handleLink();
                    }}
                  />
                </div>
                <div className="rounded-lg bg-muted/40 border p-3 text-xs text-muted-foreground space-y-1">
                  <p className="font-medium text-foreground">The doc must be set to "Anyone with the link can view".</p>
                  <p>
                    In Google Docs: <strong>Share</strong> → under <strong>General access</strong> change
                    "Restricted" to <strong>"Anyone with the link"</strong> → Viewer.
                  </p>
                  <p>For private docs, use the Upload tab instead and download as .docx.</p>
                </div>
                <div className="flex justify-end">
                  <Button
                    onClick={handleLink}
                    disabled={parsing || !link.trim()}
                  >
                    {parsing ? "Reading…" : "Import from link"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto -mx-6 px-6 space-y-3">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Found <span className="font-semibold text-foreground">{parsed.length}</span> script
                {parsed.length === 1 ? "" : "s"}
                {!aiUsed && " (AI unavailable — saved as one script)"}
              </span>
              <span>
                <span className="font-semibold text-foreground">{selectedCount}</span> selected
              </span>
            </div>

            {parsed.map((s, i) => (
              <div
                key={i}
                className={cn(
                  "border rounded-lg p-3 space-y-2 transition-opacity",
                  !s.selected && "opacity-50",
                )}
              >
                <div className="flex items-start gap-2">
                  <Checkbox
                    checked={s.selected}
                    onCheckedChange={(v) => updateScript(i, { selected: !!v })}
                    className="mt-2"
                  />
                  <Input
                    value={s.name}
                    onChange={(e) => updateScript(i, { name: e.target.value })}
                    className="flex-1 font-medium"
                    placeholder="Script name"
                  />
                  <Select
                    value={s.category}
                    onValueChange={(v) => updateScript(i, { category: v })}
                  >
                    <SelectTrigger className="w-[150px] flex-shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                        <SelectItem key={k} value={k}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={s.scope}
                    onValueChange={(v) => updateScript(i, { scope: v as "personal" | "team" })}
                  >
                    <SelectTrigger className="w-[110px] flex-shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="personal">Personal</SelectItem>
                      <SelectItem value="team">Team</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => removeScript(i)}
                    title="Remove"
                  >
                    <Trash className="w-3.5 h-3.5 text-destructive" />
                  </Button>
                </div>
                <Textarea
                  value={s.content}
                  onChange={(e) => updateScript(i, { content: e.target.value })}
                  rows={Math.min(20, Math.max(6, s.content.split("\n").length + 1))}
                  className="text-xs font-mono"
                />
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          {parsed && (
            <Button onClick={handleSaveAll} disabled={saving || selectedCount === 0}>
              {saving ? "Saving…" : `Save ${selectedCount} Script${selectedCount === 1 ? "" : "s"}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Single source of truth for the Category picker used in both the inline
 * row editor and the modal ScriptEditor. Lists the four built-in
 * categories, plus every custom category currently in use, plus a "+ New
 * custom category…" action that prompts for a name. If the current value
 * is a custom category that's NOT in the known list (e.g. the user just
 * typed it), it's still rendered as a selected option and editable via
 * the rename text box that appears beside the dropdown.
 */
function CategoryPicker({
  value,
  knownCustomCategories,
  onChange,
}: {
  value: string;
  knownCustomCategories: string[];
  onChange: (v: string) => void;
}) {
  const builtIn = ["fresh_outreach", "aged_outreach", "auto_reply_system", "general"];
  const isCustomValue = !!value && !builtIn.includes(value);
  // Make sure the current value is always selectable so the Select doesn't
  // show as empty when the value is a brand-new custom category.
  const customOptions = Array.from(
    new Set([...(isCustomValue ? [value] : []), ...knownCustomCategories]),
  ).sort((a, b) => a.localeCompare(b));
  return (
    <div className="space-y-1">
      <Select
        value={value}
        onValueChange={(v) => {
          if (v === "__new__") {
            const raw = window.prompt("Name your new script category:");
            const next = raw?.trim();
            if (next) onChange(next);
            return;
          }
          onChange(v);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="fresh_outreach">Fresh Call</SelectItem>
          <SelectItem value="aged_outreach">Aged Lead</SelectItem>
          <SelectItem value="auto_reply_system">Auto-Reply System</SelectItem>
          <SelectItem value="general">General / Objection</SelectItem>
          {customOptions.length > 0 && (
            <div className="px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground">
              Your categories
            </div>
          )}
          {customOptions.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
          <SelectItem value="__new__">+ New custom category…</SelectItem>
        </SelectContent>
      </Select>
      {isCustomValue && (
        <div className="flex gap-1">
          <Input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Custom category name"
            className="h-8 text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => onChange("general")}
            title="Switch back to a built-in category"
          >
            ×
          </Button>
        </div>
      )}
    </div>
  );
}

function ScriptEditor({
  script,
  defaultCategory,
  knownCustomCategories,
  onClose,
  onSaved,
}: {
  script: Script | null;
  /** When creating (script === null), the category to pre-select so a new
   *  script lands in the group the user clicked "+ Add" on. Ignored when
   *  editing an existing script. */
  defaultCategory?: string;
  /** Custom categories already used elsewhere — added to the picker so
   *  the user doesn't have to retype the name on every new script. */
  knownCustomCategories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(script?.name ?? "");
  const [content, setContent] = useState(script?.content ?? "");
  const [scope, setScope] = useState<"personal" | "team">(script?.scope ?? "personal");
  const [category, setCategory] = useState<string>(
    script?.category ?? defaultCategory ?? "general",
  );
  const [uploading, setUploading] = useState(false);

  const saveMut = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({ name, content, scope, category });
      const headers = { "Content-Type": "application/json" };
      return script
        ? customFetch(`/api/scripts/${script.id}`, { method: "PUT", headers, body })
        : customFetch(`/api/scripts`, { method: "POST", headers, body });
    },
    onSuccess: () => { toast({ title: script ? "Script updated" : "Script created" }); onSaved(); },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Save failed";
      toast({ title: msg, variant: "destructive" });
    },
  });

  async function handleFile(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const result = await customFetch<{ text: string; filename: string }>(
        `/api/scripts/upload`,
        { method: "POST", body: fd },
      );
      setContent(result.text);
      if (!name && result.filename) {
        setName(result.filename.replace(/\.[^.]+$/, ""));
      }
      toast({ title: "Imported text from file" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      toast({ title: msg, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{script ? "Edit Script" : "New Script"}</DialogTitle>
          <DialogDescription>
            Paste your sales script or upload a .txt, .pdf, or .docx file.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs text-muted-foreground">Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Mortgage Protection Cold Call"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs text-muted-foreground">Category</Label>
              <CategoryPicker
                value={category}
                knownCustomCategories={knownCustomCategories}
                onChange={setCategory}
              />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Visibility</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as "personal" | "team")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="personal">Personal — only me</SelectItem>
                  <SelectItem value="team">Team — shared with my team</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <Label className="text-xs text-muted-foreground">Script content</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
              >
                <Upload className="w-3 h-3 mr-1" />
                {uploading ? "Uploading…" : "Upload file"}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.pdf,.docx,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = "";
                }}
              />
            </div>
            <Textarea
              rows={14}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={`Opening:\nHi, this is [name] with PolicyPilot…\n\nDiscovery:\n1. Confirm mortgage…\n2. Ask about beneficiaries…\n\nObjections:\n- "I already have coverage" → …`}
              className="font-mono text-xs"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            onClick={() => saveMut.mutate()}
            disabled={!name.trim() || saveMut.isPending}
          >
            {saveMut.isPending ? "Saving…" : "Save Script"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
