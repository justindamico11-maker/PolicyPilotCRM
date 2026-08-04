import { useState, useRef, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import {
  Link2,
  Pencil,
  Trash2,
  ExternalLink,
  GripVertical,
  ArrowUpDown,
  Check,
  Plus,
  CornerDownLeft,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type Category = "general" | "carrier";

type SavedLink = {
  id: string;
  title: string;
  url: string;
  description: string;
  category: Category;
  position: number;
  createdAt: string;
};

const QK = ["links"] as const;

function fetchLinks(): Promise<SavedLink[]> {
  return customFetch("/api/links");
}
function createLink(data: { title: string; url: string; description: string; category: Category }): Promise<SavedLink> {
  return customFetch("/api/links", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
function updateLink(id: string, data: Partial<{ title: string; url: string; description: string; category: Category }>): Promise<SavedLink> {
  return customFetch(`/api/links/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
function reorderLinks(ids: string[], category: Category): Promise<{ ok: boolean }> {
  return customFetch("/api/links/reorder", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, category }),
  });
}
function deleteLink(id: string): Promise<void> {
  return customFetch(`/api/links/${id}`, { method: "DELETE" });
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function faviconUrl(url: string): string {
  try {
    const origin = new URL(url).origin;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(origin)}&sz=64`;
  } catch {
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(url)}&sz=64`;
  }
}

function hostname(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

type FormState = { title: string; url: string; description: string; category: Category };

function EditForm({
  initial,
  onSave,
  onCancel,
  saving,
}: {
  initial: FormState;
  onSave: (v: FormState) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [form, setForm] = useState(initial);
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((p) => ({ ...p, [k]: e.target.value }));

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onSave({ ...form, url: normalizeUrl(form.url) }); }}
      className="space-y-4"
    >
      <div className="space-y-1.5">
        <Label htmlFor="el-title">Title</Label>
        <Input id="el-title" value={form.title} onChange={set("title")} placeholder="e.g. Carrier rate sheet" required autoFocus />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="el-url">URL</Label>
        <Input id="el-url" value={form.url} onChange={set("url")} placeholder="https://example.com" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="el-desc">Description (optional)</Label>
        <Textarea id="el-desc" value={form.description} onChange={set("description")} placeholder="What this link is for..." rows={2} className="resize-none" />
      </div>
      <div className="space-y-1.5">
        <Label>Section</Label>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setForm((p) => ({ ...p, category: "carrier" }))}
            className={cn(
              "flex-1 flex items-center justify-center gap-2 rounded-lg border py-2 px-3 text-sm font-medium transition-colors",
              form.category === "carrier"
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-card text-muted-foreground hover:border-indigo-400",
            )}
          >
            <Building2 className="w-3.5 h-3.5" />
            Carrier
          </button>
          <button
            type="button"
            onClick={() => setForm((p) => ({ ...p, category: "general" }))}
            className={cn(
              "flex-1 flex items-center justify-center gap-2 rounded-lg border py-2 px-3 text-sm font-medium transition-colors",
              form.category === "general"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card text-muted-foreground hover:border-primary/50",
            )}
          >
            <Link2 className="w-3.5 h-3.5" />
            General
          </button>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      </DialogFooter>
    </form>
  );
}

// ── Link card ──────────────────────────────────────────────────────────────
function LinkCard({
  link,
  rearranging,
  onEdit,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  link: SavedLink;
  rearranging: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: (e: React.DragEvent) => void;
}) {
  return (
    <div
      draggable={rearranging}
      onDragStart={rearranging ? onDragStart : undefined}
      onDragOver={rearranging ? onDragOver : undefined}
      onDrop={rearranging ? onDrop : undefined}
      onDragEnd={rearranging ? onDragEnd : undefined}
      className={cn(
        "group relative flex flex-col rounded-xl border bg-card transition-all overflow-hidden",
        rearranging
          ? "cursor-grab active:cursor-grabbing border-dashed border-2 hover:border-primary select-none shadow-none"
          : "shadow-sm hover:shadow-md hover:border-primary/50",
      )}
    >
      {rearranging ? (
        <div className="flex items-center gap-3 p-4">
          <GripVertical className="w-5 h-5 text-muted-foreground shrink-0" />
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={faviconUrl(link.url)}
              alt=""
              className="w-8 h-8 rounded-md shrink-0 bg-muted object-contain"
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
            />
            <span className="font-semibold text-sm truncate">{link.title}</span>
          </div>
        </div>
      ) : (
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col flex-1 p-4 sm:p-5 gap-3"
        >
          <div className="flex items-center justify-between">
            <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0">
              <img
                src={faviconUrl(link.url)}
                alt=""
                className="w-8 h-8 object-contain"
                onError={(e) => {
                  const img = e.currentTarget as HTMLImageElement;
                  img.style.display = "none";
                  if (img.parentElement) {
                    img.parentElement.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>`;
                  }
                }}
              />
            </div>
            <ExternalLink className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-sm leading-snug line-clamp-2">{link.title}</p>
            {link.description && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{link.description}</p>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground/60 truncate mt-auto">{hostname(link.url)}</p>
        </a>
      )}

      {!rearranging && (
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button
            size="icon" variant="secondary" className="h-7 w-7 shadow-sm"
            title="Edit" onClick={(e) => { e.preventDefault(); onEdit(); }}
          >
            <Pencil className="w-3 h-3" />
          </Button>
          <Button
            size="icon" variant="secondary"
            className="h-7 w-7 shadow-sm text-destructive hover:text-destructive hover:bg-destructive/10"
            title="Delete" onClick={(e) => { e.preventDefault(); onDelete(); }}
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Section ────────────────────────────────────────────────────────────────
function LinkSection({
  category,
  links,
  allLinks,
  rearranging,
  onEdit,
  onDelete,
  onReorder,
}: {
  category: Category;
  links: SavedLink[];
  allLinks: SavedLink[];          // full server list, for reorder base
  rearranging: boolean;
  onEdit: (link: SavedLink) => void;
  onDelete: (link: SavedLink) => void;
  onReorder: (ordered: SavedLink[]) => void;
}) {
  const dragId = useRef<string | null>(null);
  const dragOverId = useRef<string | null>(null);
  const [localOrder, setLocalOrder] = useState<SavedLink[] | null>(null);

  const displayed = localOrder ?? links;

  // Reset local order when server data changes (e.g. after save)
  const prevLinks = useRef(links);
  if (prevLinks.current !== links) {
    prevLinks.current = links;
    setLocalOrder(null);
  }

  const onDragStart = (id: string) => (e: React.DragEvent) => {
    dragId.current = id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };

  const onDragOver = (id: string) => (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverId.current === id) return;
    dragOverId.current = id;
    setLocalOrder((prev) => {
      const base = prev ?? links;
      const from = base.findIndex((l) => l.id === dragId.current);
      const to = base.findIndex((l) => l.id === id);
      if (from === -1 || to === -1 || from === to) return base;
      const next = [...base];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const onDrop = () => { dragOverId.current = null; dragId.current = null; };

  const onDragEnd = () => {
    dragId.current = null;
    dragOverId.current = null;
    if (localOrder) onReorder(localOrder);
  };

  if (links.length === 0 && !rearranging) return null;

  return (
    <div>
      {/* Section header */}
      <div className={cn(
        "flex items-center gap-2 mb-3 pb-2 border-b",
        category === "carrier" ? "border-indigo-200 dark:border-indigo-800" : "border-border",
      )}>
        {category === "carrier" ? (
          <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
        ) : (
          <Link2 className="w-4 h-4 text-muted-foreground shrink-0" />
        )}
        <h2 className={cn(
          "text-sm font-semibold uppercase tracking-wide",
          category === "carrier"
            ? "text-indigo-700 dark:text-indigo-300"
            : "text-muted-foreground",
        )}>
          {category === "carrier" ? "Carrier Links" : "General Links"}
        </h2>
        <span className="text-xs text-muted-foreground/60 ml-1">{links.length}</span>
      </div>

      {links.length === 0 ? (
        <p className="text-sm text-muted-foreground/60 italic py-2">
          No carrier links saved yet — use the save bar above and choose "Carrier".
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {displayed.map((link) => (
            <LinkCard
              key={link.id}
              link={link}
              rearranging={rearranging}
              onEdit={() => onEdit(link)}
              onDelete={() => onDelete(link)}
              onDragStart={onDragStart(link.id)}
              onDragOver={onDragOver(link.id)}
              onDrop={onDrop}
              onDragEnd={onDragEnd}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
export default function LinksPage() {
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: serverLinks = [], isLoading } = useQuery({ queryKey: QK, queryFn: fetchLinks });

  const carrierLinks = useMemo(() => serverLinks.filter((l) => l.category === "carrier"), [serverLinks]);
  const generalLinks = useMemo(() => serverLinks.filter((l) => l.category === "general"), [serverLinks]);

  const [rearranging, setRearranging] = useState(false);
  const [editTarget, setEditTarget] = useState<SavedLink | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedLink | null>(null);

  // Quick-add bar
  const [quickUrl, setQuickUrl] = useState("");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCategory, setQuickCategory] = useState<Category>("general");
  const titleRef = useRef<HTMLInputElement>(null);

  const addMut = useMutation({
    mutationFn: createLink,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK });
      setQuickUrl("");
      setQuickTitle("");
      toast({ title: "Link saved" });
    },
    onError: () => toast({ title: "Failed to save link", variant: "destructive" }),
  });

  const editMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<FormState> }) => updateLink(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: QK }); setEditTarget(null); toast({ title: "Link updated" }); },
    onError: () => toast({ title: "Failed to update link", variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteLink(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: QK }); setDeleteTarget(null); toast({ title: "Link removed" }); },
    onError: () => toast({ title: "Failed to delete link", variant: "destructive" }),
  });

  const reorderMut = useMutation({
    mutationFn: ({ ids, category }: { ids: string[]; category: Category }) => reorderLinks(ids, category),
    onSuccess: () => { qc.invalidateQueries({ queryKey: QK }); },
    onError: () => toast({ title: "Failed to save order", variant: "destructive" }),
  });

  const handleQuickSave = () => {
    const url = normalizeUrl(quickUrl);
    const title = quickTitle.trim() || url;
    if (!url) return;
    addMut.mutate({ title, url, description: "", category: quickCategory });
  };

  const onQuickUrlKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (quickTitle.trim()) { handleQuickSave(); }
      else { titleRef.current?.focus(); }
    }
  };

  const canSave = quickUrl.trim().length > 0;
  const hasAny = serverLinks.length > 0;
  const hasMultipleInAnySection = carrierLinks.length > 1 || generalLinks.length > 1;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-8">

      {/* ── Header ──────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Saved Links</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Carrier portals and general tools, organised into sections.
          </p>
        </div>
        {hasMultipleInAnySection && (
          rearranging ? (
            <Button size="sm" className="gap-2" onClick={() => setRearranging(false)}>
              <Check className="w-3.5 h-3.5" />
              Done rearranging
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="gap-2" onClick={() => setRearranging(true)}>
              <ArrowUpDown className="w-3.5 h-3.5" />
              Rearrange
            </Button>
          )
        )}
      </div>

      {/* ── Quick-add bar ────────────────────────────────────── */}
      <div className="rounded-xl border bg-card p-4 shadow-sm space-y-3">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Save a link</p>

        {/* Category toggle */}
        <div className="flex gap-2 w-fit">
          <button
            type="button"
            onClick={() => setQuickCategory("carrier")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
              quickCategory === "carrier"
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-card text-muted-foreground hover:border-indigo-400 hover:text-indigo-600",
            )}
          >
            <Building2 className="w-3.5 h-3.5" />
            Carrier
          </button>
          <button
            type="button"
            onClick={() => setQuickCategory("general")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
              quickCategory === "general"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground",
            )}
          >
            <Link2 className="w-3.5 h-3.5" />
            General
          </button>
        </div>

        {/* URL + label + save */}
        <div className="flex gap-2 flex-wrap sm:flex-nowrap">
          <div className="relative flex-1 min-w-0">
            <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              onKeyDown={onQuickUrlKeyDown}
              placeholder="Paste a URL…"
              className="pl-9 h-10"
              autoComplete="off"
            />
          </div>
          <Input
            ref={titleRef}
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && canSave) handleQuickSave(); }}
            placeholder="Label (optional)"
            className="h-10 sm:w-52"
          />
          <Button
            onClick={handleQuickSave}
            disabled={!canSave || addMut.isPending}
            className={cn(
              "h-10 gap-2 shrink-0",
              quickCategory === "carrier" && "bg-indigo-600 hover:bg-indigo-700 text-white",
            )}
          >
            {addMut.isPending ? "Saving…" : (
              <>
                <Plus className="w-4 h-4" />
                Save to {quickCategory === "carrier" ? "Carrier" : "General"}
                <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border border-current/30 bg-current/10 px-1 text-[10px]">
                  <CornerDownLeft className="w-2.5 h-2.5" />
                </kbd>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* ── Sections ────────────────────────────────────────── */}
      {isLoading ? (
        <div className="py-20 text-center text-muted-foreground text-sm">Loading…</div>
      ) : !hasAny ? (
        <div className="py-20 flex flex-col items-center gap-4 text-center">
          <div className="rounded-2xl bg-muted p-5">
            <Link2 className="w-8 h-8 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium">No links saved yet</p>
            <p className="text-sm text-muted-foreground mt-1 max-w-xs">
              Choose Carrier or General above, then paste a URL and hit Save.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          <LinkSection
            category="carrier"
            links={carrierLinks}
            allLinks={serverLinks}
            rearranging={rearranging}
            onEdit={setEditTarget}
            onDelete={setDeleteTarget}
            onReorder={(ordered) => reorderMut.mutate({ ids: ordered.map((l) => l.id), category: "carrier" })}
          />
          <LinkSection
            category="general"
            links={generalLinks}
            allLinks={serverLinks}
            rearranging={rearranging}
            onEdit={setEditTarget}
            onDelete={setDeleteTarget}
            onReorder={(ordered) => reorderMut.mutate({ ids: ordered.map((l) => l.id), category: "general" })}
          />
        </div>
      )}

      {/* Edit Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(o) => { if (!o) setEditTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit Link</DialogTitle></DialogHeader>
          {editTarget && (
            <EditForm
              initial={{ title: editTarget.title, url: editTarget.url, description: editTarget.description, category: editTarget.category }}
              onSave={(v) => editMut.mutate({ id: editTarget.id, data: v })}
              onCancel={() => setEditTarget(null)}
              saving={editMut.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove link?</AlertDialogTitle>
            <AlertDialogDescription>
              "{deleteTarget?.title}" will be removed. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
