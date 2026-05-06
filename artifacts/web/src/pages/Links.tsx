import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import {
  Link2,
  Plus,
  Pencil,
  Trash2,
  ExternalLink,
  Check,
  X,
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

function deleteLink(id: string): Promise<void> {
  return customFetch(`/api/links/${id}`, { method: "DELETE" });
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

type FormState = { title: string; url: string; description: string };
const EMPTY: FormState = { title: "", url: "", description: "" };

function LinkForm({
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({ ...form, url: normalizeUrl(form.url) });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="link-title">Title</Label>
        <Input
          id="link-title"
          value={form.title}
          onChange={set("title")}
          placeholder="e.g. Carrier rate sheet"
          required
          autoFocus
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="link-url">URL</Label>
        <Input
          id="link-url"
          value={form.url}
          onChange={set("url")}
          placeholder="https://example.com"
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="link-desc">Description (optional)</Label>
        <Textarea
          id="link-desc"
          value={form.description}
          onChange={set("description")}
          placeholder="What this link is for..."
          rows={2}
          className="resize-none"
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export default function LinksPage() {
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: links = [], isLoading } = useQuery({ queryKey: QK, queryFn: fetchLinks });

  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SavedLink | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedLink | null>(null);

  const addMut = useMutation({
    mutationFn: createLink,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK });
      setAddOpen(false);
      toast({ title: "Link saved" });
    },
    onError: () => toast({ title: "Failed to save link", variant: "destructive" }),
  });

  const editMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<FormState> }) => updateLink(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK });
      setEditTarget(null);
      toast({ title: "Link updated" });
    },
    onError: () => toast({ title: "Failed to update link", variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteLink(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK });
      setDeleteTarget(null);
      toast({ title: "Link removed" });
    },
    onError: () => toast({ title: "Failed to delete link", variant: "destructive" }),
  });

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Saved Links</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Quick access to carrier sites, rate sheets, tools, and anything else you use often.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} className="gap-2 shrink-0">
          <Plus className="w-4 h-4" />
          Add Link
        </Button>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="py-16 text-center text-muted-foreground text-sm">Loading…</div>
      ) : links.length === 0 ? (
        <div className="py-16 flex flex-col items-center gap-3 text-center">
          <div className="rounded-full bg-muted p-4">
            <Link2 className="w-6 h-6 text-muted-foreground" />
          </div>
          <p className="text-sm text-muted-foreground max-w-xs">
            No links saved yet. Add carrier portals, rate sheets, or any site you visit often.
          </p>
          <Button variant="outline" size="sm" onClick={() => setAddOpen(true)} className="gap-2 mt-1">
            <Plus className="w-4 h-4" />
            Add your first link
          </Button>
        </div>
      ) : (
        <div className="grid gap-3">
          {links.map((link) => (
            <div
              key={link.id}
              className={cn(
                "group flex items-start gap-4 rounded-xl border bg-card p-4",
                "hover:border-primary/40 transition-colors",
              )}
            >
              {/* Favicon + open */}
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 shrink-0"
                title={`Open ${link.title}`}
              >
                <img
                  src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(link.url)}&sz=32`}
                  alt=""
                  className="w-6 h-6 rounded"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                  }}
                />
              </a>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-sm hover:underline"
                >
                  {link.title}
                  <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" />
                </a>
                {link.description && (
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{link.description}</p>
                )}
                <p className="text-xs text-muted-foreground/60 mt-0.5 truncate">{link.url}</p>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  title="Edit"
                  onClick={() => setEditTarget(link)}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-destructive hover:text-destructive"
                  title="Delete"
                  onClick={() => setDeleteTarget(link)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Link</DialogTitle>
          </DialogHeader>
          <LinkForm
            initial={EMPTY}
            onSave={(v) => addMut.mutate(v)}
            onCancel={() => setAddOpen(false)}
            saving={addMut.isPending}
          />
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(o) => { if (!o) setEditTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Link</DialogTitle>
          </DialogHeader>
          {editTarget && (
            <LinkForm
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
              "{deleteTarget?.title}" will be removed from your saved links. This can't be undone.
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
