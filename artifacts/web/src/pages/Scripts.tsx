import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { Plus, Edit2, Trash2, Upload, Users, User as UserIcon, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

type Script = {
  id: string;
  name: string;
  content: string;
  ownerUserId: string;
  scope: "personal" | "team";
  createdAt: string;
  updatedAt: string;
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

  const [editing, setEditing] = useState<Script | null>(null);
  const [creating, setCreating] = useState(false);

  const refresh = () => qc.invalidateQueries({ queryKey: SCRIPTS_KEY });

  const del = useMutation({
    mutationFn: (id: string) =>
      customFetch(`/api/scripts/${id}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast({ title: "Script deleted" }); },
    onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
  });

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Call Scripts</h1>
          <p className="text-sm text-muted-foreground">
            Scripts your AI coach uses to suggest responses during live calls.
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="w-4 h-4 mr-2" /> New Script
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center text-muted-foreground py-12">Loading…</div>
      ) : scripts.length === 0 ? (
        <div className="text-center py-16 bg-white border rounded-xl">
          <FileText className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-muted-foreground mb-4">No scripts yet.</p>
          <Button onClick={() => setCreating(true)}>
            <Plus className="w-4 h-4 mr-2" /> Create your first script
          </Button>
        </div>
      ) : (
        <div className="grid gap-3">
          {scripts.map((s) => (
            <div key={s.id} className="bg-white border rounded-xl p-4">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-semibold text-foreground truncate">{s.name}</h3>
                    <Badge variant={s.scope === "team" ? "default" : "secondary"} className="text-[10px]">
                      {s.scope === "team" ? (
                        <><Users className="w-3 h-3 mr-1" /> Team</>
                      ) : (
                        <><UserIcon className="w-3 h-3 mr-1" /> Personal</>
                      )}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Updated {new Date(s.updatedAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                    <Edit2 className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => {
                    if (confirm(`Delete "${s.name}"?`)) del.mutate(s.id);
                  }}>
                    <Trash2 className="w-3.5 h-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
              <p className="text-sm text-muted-foreground line-clamp-2 whitespace-pre-wrap">
                {s.content || <em>(empty)</em>}
              </p>
            </div>
          ))}
        </div>
      )}

      {(creating || editing) && (
        <ScriptEditor
          script={editing}
          onClose={() => { setCreating(false); setEditing(null); }}
          onSaved={() => { refresh(); setCreating(false); setEditing(null); }}
        />
      )}
    </div>
  );
}

function ScriptEditor({
  script,
  onClose,
  onSaved,
}: {
  script: Script | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(script?.name ?? "");
  const [content, setContent] = useState(script?.content ?? "");
  const [scope, setScope] = useState<"personal" | "team">(script?.scope ?? "personal");
  const [uploading, setUploading] = useState(false);

  const saveMut = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({ name, content, scope });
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
