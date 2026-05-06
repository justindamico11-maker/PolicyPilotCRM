import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Send, X, CalendarCheck2, MessageCircle, ChevronRight } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";

type Intent = "interested" | "not_interested" | "asking_question" | "picked_time" | "other";
type Status = "pending" | "sent" | "dismissed";

type Draft = {
  id: string;
  leadId: string;
  leadName: string;
  leadPhone: string;
  inboundMessage: string;
  draftMessage: string;
  intent: Intent;
  proposedAppointmentAt: string | null;
  status: Status;
  createdAt: string;
};

const INTENT_LABEL: Record<Intent, { label: string; color: string }> = {
  interested:       { label: "Interested",       color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  picked_time:      { label: "Picked a time",    color: "bg-violet-50 text-violet-700 border-violet-200" },
  asking_question:  { label: "Question",         color: "bg-amber-50 text-amber-700 border-amber-200" },
  not_interested:   { label: "Not interested",   color: "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700" },
  other:            { label: "Other",            color: "bg-blue-50 text-blue-700 border-border" },
};

export default function AiDraftsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: drafts = [], isLoading } = useQuery<Draft[]>({
    queryKey: ["ai-drafts", "pending"],
    queryFn: () => customFetch<Draft[]>(`/api/ai/drafts?status=pending`),
    refetchInterval: 30_000,
  });
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["ai-drafts"] });

  return (
    <div className="max-w-3xl mx-auto p-6">
      <div className="flex items-center gap-2 mb-1">
        <Bot className="w-5 h-5 text-primary" />
        <h1 className="text-xl font-bold text-foreground">AI Drafts</h1>
      </div>
      <p className="text-sm text-muted-foreground mb-6">
        Pending AI-drafted replies to inbound texts. One-tap send, edit, or dismiss.
      </p>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground text-sm">Loading…</div>
      ) : drafts.length === 0 ? (
        <div className="text-center py-16 bg-card border rounded-xl">
          <MessageCircle className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-muted-foreground">No pending drafts.</p>
          <p className="text-xs text-muted-foreground/80 mt-1">
            When a lead replies to one of your texts, the AI's draft will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {drafts.map((d) => (
            <DraftCard key={d.id} draft={d} agentPhone={profile?.phoneNumber ?? ""} onChange={refresh} onToast={(m) => toast({ title: m })} />
          ))}
        </div>
      )}
    </div>
  );
}

function DraftCard({
  draft, agentPhone, onChange, onToast,
}: {
  draft: Draft;
  agentPhone: string;
  onChange: () => void;
  onToast: (msg: string) => void;
}) {
  const [edit, setEdit] = useState(draft.draftMessage);
  const intent = INTENT_LABEL[draft.intent];

  const sendMut = useMutation({
    mutationFn: () => customFetch(`/api/ai/drafts/${draft.id}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: edit }),
    }),
    onSuccess: () => { onToast("Reply sent"); onChange(); },
    onError: (e: unknown) => onToast(e instanceof Error ? e.message : "Send failed"),
  });
  const dismissMut = useMutation({
    mutationFn: () => customFetch(`/api/ai/drafts/${draft.id}/dismiss`, { method: "POST" }),
    onSuccess: () => { onToast("Draft dismissed"); onChange(); },
    onError: () => onToast("Dismiss failed"),
  });
  const bookMut = useMutation({
    mutationFn: () => customFetch(`/api/ai/drafts/${draft.id}/book`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentPhone }),
    }),
    onSuccess: () => { onToast("Appointment booked + confirmation sent"); onChange(); },
    onError: (e: unknown) => onToast(e instanceof Error ? e.message : "Booking failed"),
  });

  const apptWhen = draft.proposedAppointmentAt
    ? new Date(draft.proposedAppointmentAt).toLocaleString()
    : null;

  return (
    <div className="bg-card border rounded-xl p-4 space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-0.5">
            <Link href={`/leads/${draft.leadId}`}>
              <a className="font-semibold text-foreground hover:underline truncate flex items-center gap-1">
                {draft.leadName}
                <ChevronRight className="w-3.5 h-3.5 opacity-50" />
              </a>
            </Link>
            <Badge variant="outline" className={`text-[10px] ${intent.color}`}>{intent.label}</Badge>
          </div>
          <div className="text-xs text-muted-foreground">
            {draft.leadPhone} · {new Date(draft.createdAt).toLocaleString()}
          </div>
        </div>
      </div>

      {/* Inbound from lead */}
      <div className="text-sm bg-muted/40 border rounded-lg px-3 py-2">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
          They said
        </div>
        <div className="text-foreground whitespace-pre-wrap">{draft.inboundMessage}</div>
      </div>

      {/* Picked-time callout */}
      {apptWhen && (
        <div className="flex items-center gap-2 text-sm bg-violet-50 border border-violet-200 rounded-lg px-3 py-2 text-violet-800">
          <CalendarCheck2 className="w-4 h-4 flex-shrink-0" />
          <span>Proposed: <strong>{apptWhen}</strong></span>
        </div>
      )}

      {/* Editable AI draft */}
      <div>
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
          AI draft (edit before sending if needed)
        </div>
        <Textarea
          rows={3}
          value={edit}
          onChange={(e) => setEdit(e.target.value)}
          className="text-sm"
        />
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2 justify-end">
        <Button variant="ghost" size="sm" onClick={() => dismissMut.mutate()} disabled={dismissMut.isPending}>
          <X className="w-4 h-4 mr-1" /> Dismiss
        </Button>
        {apptWhen && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => bookMut.mutate()}
            disabled={bookMut.isPending || !agentPhone}
            title={!agentPhone ? "Set your phone number in Settings first" : ""}
          >
            <CalendarCheck2 className="w-4 h-4 mr-1" />
            {bookMut.isPending ? "Booking…" : "Book + Confirm"}
          </Button>
        )}
        <Button size="sm" onClick={() => sendMut.mutate()} disabled={sendMut.isPending || !edit.trim()}>
          <Send className="w-4 h-4 mr-1" />
          {sendMut.isPending ? "Sending…" : "Send"}
        </Button>
      </div>
    </div>
  );
}
