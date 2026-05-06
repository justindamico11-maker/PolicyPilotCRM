import { useState, useRef } from "react";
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

type SavedLink = {
  id: string;
  title: string;
  url: string;
  description: string;
  position: number;
  createdAt: string;
};

const QK = ["links"] as const;

function fetchLinks(): Promise<SavedLink[]> {
  return customFetch("/api/links");
}
function createLink(data: { title: string; url: string; description: string }): Promise<SavedLink> {
  return customFetch("/api/links", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
function updateLink(id: string, data: { title?: string; url?: string; description?: string }): Promise<SavedLink> {
  return customFetch(`/api/links/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
function reorderLinks(ids: string[]): Promise<{ ok: boolean }> {
  return customFetch("/api/links/reorder", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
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

type FormState = { title: string; url: string; description: string };
const EMPTY: FormState = { title: "", url: "", description: "" };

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
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      </DialogFooter>
    </form>
  );
}

export default function LinksPage() {
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: serverLinks = [], isLoading } = useQuery({ queryKey: QK, queryFn: fetchLinks });

  const [localOrder, setLocalOrder] = useState<SavedLink[] | null>(null);
  const links = localOrder ?? serverLinks;

  const [rearranging, setRearranging] = useState(false);
  const [editTarget, setEditTarget] = useState<SavedLink | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedLink | null>(null);

  // Quick-add bar state
  const [quickUrl, setQuickUrl] = useState("");
  const [quickTitle, setQuickTitle] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);

  const dragId = useRef<string | null>(null);
  const dragOverId = useRef<string | null>(null);

  const addMut = useMutation({
    mutationFn: createLink,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK });
      setLocalOrder(null);
      setQuickUrl("");
      setQuickTitle("");
      toast({ title: "Link saved" });
    },
    onError: () => toast({ title: "Failed to save link", variant: "destructive" }),
  });

  const editMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<FormState> }) => updateLink(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: QK }); setLocalOrder(null); setEditTarget(null); toast({ title: "Link updated" }); },
    onError: () => toast({ title: "Failed to update link", variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteLink(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: QK }); setLocalOrder(null); setDeleteTarget(null); toast({ title: "Link removed" }); },
    onError: () => toast({ title: "Failed to delete link", variant: "destructive" }),
  });

  const reorderMut = useMutation({
    mutationFn: (ids: string[]) => reorderLinks(ids),
    onSuccess: () => { qc.invalidateQueries({ queryKey: QK }); },
    onError: () => { setLocalOrder(null); toast({ title: "Failed to save order", variant: "destructive" }); },
  });

  // Quick-add submit
  const handleQuickSave = () => {
    const url = normalizeUrl(quickUrl);
    const title = quickTitle.trim() || url;
    if (!url) return;
    addMut.mutate({ title, url, description: "" });
  };

  const onQuickUrlKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (quickTitle.trim()) {
        handleQuickSave();
      } else {
        titleRef.current?.focus();
      }
    }
  };

  // Drag handlers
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
      const base = prev ?? serverLinks;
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
    if (localOrder) reorderMut.mutate(localOrder.map((l) => l.id));
  };

  const canSave = quickUrl.trim().length > 0;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">

      {/* ── Header ─────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Saved Links</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Quick access to carrier portals, rate sheets, and tools you use every day.
          </p>
        </div>
        {links.length > 1 && (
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

      {/* ── Quick-add bar ───────────────────────────────────── */}
      <div className="rounded-xl border bg-card p-4 shadow-sm">
        <p className="text-xs font-medium text-muted-foreground mb-3 uppercase tracking-wide">Save a link</p>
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
            className="h-10 gap-2 shrink-0"
          >
            {addMut.isPending ? (
              "Saving…"
            ) : (
              <>
                <Plus className="w-4 h-4" />
                Save
                <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border border-primary-foreground/30 bg-primary-foreground/10 px-1 text-[10px] font-sans">
                  <CornerDownLeft className="w-2.5 h-2.5" />
                </kbd>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* ── Link grid ───────────────────────────────────────── */}
      {isLoading ? (
        <div className="py-20 text-center text-muted-foreground text-sm">Loading…</div>
      ) : links.length === 0 ? (
        <div className="py-20 flex flex-col items-center gap-4 text-center">
          <div className="rounded-2xl bg-muted p-5">
            <Link2 className="w-8 h-8 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium">No links saved yet</p>
            <p className="text-sm text-muted-foreground mt-1 max-w-xs">
              Paste a URL in the bar above to save carrier portals, rate sheets, or any site you visit often.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {links.map((link) => (
            <div
              key={link.id}
              draggable={rearranging}
              onDragStart={rearranging ? onDragStart(link.id) : undefined}
              onDragOver={rearranging ? onDragOver(link.id) : undefined}
              onDrop={rearranging ? onDrop : undefined}
              onDragEnd={rearranging ? onDragEnd : undefined}
              className={cn(
                "group relative flex flex-col rounded-xl border bg-card transition-all overflow-hidden",
                rearranging
                  ? "cursor-grab active:cursor-grabbing border-dashed border-2 hover:border-primary select-none shadow-none"
                  : "shadow-sm hover:shadow-md hover:border-primary/50",
              )}
            >
              {/* Card body — clicking opens the link (non-rearrange mode) */}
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
                  className="flex flex-col flex-1 p-5 gap-3"
                >
                  {/* Favicon row */}
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0">
                      <img
                        src={faviconUrl(link.url)}
                        alt=""
                        className="w-8 h-8 object-contain"
                        onError={(e) => {
                          const img = e.currentTarget as HTMLImageElement;
                          img.style.display = "none";
                          img.parentElement!.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>`;
                        }}
                      />
                    </div>
                    <ExternalLink className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>

                  {/* Title + description */}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm leading-snug line-clamp-2">{link.title}</p>
                    {link.description && (
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{link.description}</p>
                    )}
                  </div>

                  {/* Domain chip */}
                  <p className="text-[11px] text-muted-foreground/60 truncate mt-auto">
                    {(() => { try { return new URL(link.url).hostname.replace(/^www\./, ""); } catch { return link.url; } })()}
                  </p>
                </a>
              )}

              {/* Hover action bar — shown in non-rearrange mode */}
              {!rearranging && (
                <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Button
                    size="icon"
                    variant="secondary"
                    className="h-7 w-7 shadow-sm"
                    title="Edit"
                    onClick={(e) => { e.preventDefault(); setEditTarget(link); }}
                  >
                    <Pencil className="w-3 h-3" />
                  </Button>
                  <Button
                    size="icon"
                    variant="secondary"
                    className="h-7 w-7 shadow-sm text-destructive hover:text-destructive hover:bg-destructive/10"
                    title="Delete"
                    onClick={(e) => { e.preventDefault(); setDeleteTarget(link); }}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Edit Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(o) => { if (!o) setEditTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit Link</DialogTitle></DialogHeader>
          {editTarget && (
            <EditForm
              initial={{ title: editTarget.title, url: editTarget.url, description: editTarget.description }}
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
