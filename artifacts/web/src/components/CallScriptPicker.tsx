import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Phone, Sparkles, Users, User as UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { customFetch } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

type Script = {
  id: string;
  name: string;
  scope: "personal" | "team";
  category?: string;
  isPrimary?: boolean;
};

const NO_SCRIPT = "__none__";

export default function CallScriptPicker({
  open,
  onOpenChange,
  leadId,
  leadPhone,
  leadName,
  onCallStarted,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  leadId: string;
  leadPhone: string;
  leadName: string;
  /** Fired once the bridged call is initiated. `activityId` points at
   *  the call_out row inserted by /api/call so the post-call prompt
   *  can attach an outcome to *this* call (not "newest call_out"). */
  onCallStarted: (info: { sessionId: string | null; activityId: number | null }) => void;
}) {
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState<string>(NO_SCRIPT);

  const { data: scripts = [], isLoading } = useQuery({
    queryKey: ["scripts"],
    queryFn: () => customFetch<Script[]>(`/api/scripts`),
    enabled: open,
  });

  // Auto-select the agent's primary Fresh Call script when the picker opens
  // — that's the script they marked as "main" on the Scripts page. Falls
  // back to any other primary if there's no fresh primary. Agent can still
  // change it before starting the call.
  useEffect(() => {
    if (!open || scripts.length === 0) return;
    if (selectedId !== NO_SCRIPT) return;
    const freshPrimary = scripts.find((s) => s.isPrimary && s.category === "fresh_outreach");
    const anyPrimary = scripts.find((s) => s.isPrimary);
    const pick = freshPrimary ?? anyPrimary;
    if (pick) setSelectedId(pick.id);
  }, [open, scripts, selectedId]);

  const startCall = useMutation({
    mutationFn: () =>
      customFetch<{ success: boolean; callSid: string; sessionId?: string; activityId?: number | null }>(`/api/call`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: leadPhone,
          leadId,
          scriptId: selectedId === NO_SCRIPT ? undefined : selectedId,
        }),
      }),
    onSuccess: (res) => {
      toast({ title: "Calling your phone — answer to connect to the lead." });
      onOpenChange(false);
      onCallStarted({
        sessionId: res.sessionId ?? null,
        activityId: res.activityId ?? null,
      });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Call failed";
      toast({ title: msg, variant: "destructive" });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Start AI-Coached Call</DialogTitle>
          <DialogDescription>
            We'll call your phone first, then connect you to {leadName}.
            The AI coach will listen in real time and suggest responses based on the script you pick.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs text-muted-foreground">Coaching script</Label>
            <Select value={selectedId} onValueChange={setSelectedId}>
              <SelectTrigger>
                <SelectValue placeholder={isLoading ? "Loading scripts…" : "Choose a script"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SCRIPT}>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                    Call without a script
                  </div>
                </SelectItem>
                {scripts.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <div className="flex items-center gap-2">
                      {s.scope === "team"
                        ? <Users className="w-3.5 h-3.5 text-primary" />
                        : <UserIcon className="w-3.5 h-3.5 text-muted-foreground" />}
                      {s.name}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {scripts.length === 0 && !isLoading && (
              <p className="text-xs text-muted-foreground mt-1">
                No scripts yet. You can still place the call — coach will run scriptless.
              </p>
            )}
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-900">
            <strong>Recording disclosure:</strong> The lead will hear "this call may be
            recorded for quality and training purposes" before being connected. This
            is required for legal compliance in many states.
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => startCall.mutate()} disabled={startCall.isPending}>
            <Sparkles className="w-3.5 h-3.5 mr-1.5" />
            {startCall.isPending ? "Starting…" : "Start Call with AI Coach"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
