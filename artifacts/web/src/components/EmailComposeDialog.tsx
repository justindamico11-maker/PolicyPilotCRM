import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

type GmailStatus = { configured: boolean; connected: boolean; email: string | null };

export default function EmailComposeDialog({
  open,
  onOpenChange,
  to,
  subject,
  body,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  to?: string;
  subject?: string;
  body?: string;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [draft, setDraft] = useState({ to: "", subject: "", body: "" });
  const [sending, setSending] = useState(false);

  const status = useQuery<GmailStatus>({
    queryKey: ["gmail", "status"],
    queryFn: () => customFetch<GmailStatus>("/api/gmail/status"),
    staleTime: 30_000,
  });

  // Re-seed the draft each time the dialog opens so the prefilled values
  // (e.g. lead email + name) stay accurate when reopened for a different lead.
  useEffect(() => {
    if (!open) return;
    setDraft({ to: to ?? "", subject: subject ?? "", body: body ?? "" });
  }, [open, to, subject, body]);

  async function send() {
    if (!draft.to.trim()) {
      toast({ title: "Add a recipient", variant: "destructive" });
      return;
    }
    setSending(true);
    try {
      await customFetch("/api/gmail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      toast({ title: "Email sent" });
      onOpenChange(false);
      qc.invalidateQueries({ queryKey: ["gmail", "messages"] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Try again";
      const needsReauth = msg.includes("send_scope_missing") || msg.includes("403");
      const notConnected = msg.includes("not_connected") || msg.includes("401");
      toast({
        title: notConnected
          ? "Connect Gmail first"
          : needsReauth
            ? "Reconnect Gmail to send"
            : "Couldn't send",
        description: notConnected
          ? "Open the Gmail tab to sign in with Google."
          : needsReauth
            ? "Disconnect and sign in again to grant send permission."
            : msg,
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-3 border-b">
          <DialogTitle className="text-base font-medium">New message</DialogTitle>
        </DialogHeader>
        <div className="px-5 py-3 space-y-2">
          <div className="flex items-center gap-3 border-b pb-2">
            <Label className="text-xs text-muted-foreground w-14">From</Label>
            <span className="text-sm text-foreground truncate">
              {status.data?.email ?? "(connected account)"}
            </span>
          </div>
          <div className="flex items-center gap-3 border-b pb-2">
            <Label htmlFor="lead-compose-to" className="text-xs text-muted-foreground w-14">
              To
            </Label>
            <Input
              id="lead-compose-to"
              value={draft.to}
              onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
              placeholder="recipient@example.com"
              className="flex-1 border-0 shadow-none focus-visible:ring-0 px-0 h-8"
              data-testid="lead-compose-to"
            />
          </div>
          <div className="flex items-center gap-3 border-b pb-2">
            <Label htmlFor="lead-compose-subject" className="text-xs text-muted-foreground w-14">
              Subject
            </Label>
            <Input
              id="lead-compose-subject"
              value={draft.subject}
              onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
              className="flex-1 border-0 shadow-none focus-visible:ring-0 px-0 h-8"
              data-testid="lead-compose-subject"
            />
          </div>
          <Textarea
            value={draft.body}
            onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
            placeholder="Write your message…"
            rows={12}
            className="border-0 shadow-none focus-visible:ring-0 px-0 resize-none min-h-[240px]"
            data-testid="lead-compose-body"
          />
        </div>
        <DialogFooter className="px-5 py-3 border-t bg-muted/30 flex justify-between sm:justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={sending}
          >
            Discard
          </Button>
          <Button onClick={send} disabled={sending} data-testid="lead-compose-send">
            {sending ? "Sending…" : "Send"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
