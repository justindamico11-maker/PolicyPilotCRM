import { useEffect, useRef, useState } from "react";
import { useParams, useLocation } from "wouter";
import { ArrowLeft, Phone, MessageSquare, Calendar as CalendarIcon, Trash2, PhoneIncoming, PhoneOutgoing, MessageCircle, StickyNote, Send, X, Sparkles, Clock, Pencil, Check, CheckCircle2, XCircle, Loader2, Tag, FileText, Maximize2, ChevronRight, Activity as ActivityIcon, Shield, DollarSign, MapPin, Mail, Building2, Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import InsurancePolicyEditor from "@/components/InsurancePolicyEditor";
import CallScriptPicker from "@/components/CallScriptPicker";
import EmailComposeDialog from "@/components/EmailComposeDialog";
import { DatePicker, TimePicker } from "@/components/DatePicker";
import LiveCallCoach from "@/components/LiveCallCoach";
import CallSessionsList from "@/components/CallSessionsList";
import LeadFollowUpTasks from "@/components/LeadFollowUpTasks";
import LeadSchedulePopover from "@/components/LeadSchedulePopover";
import MentionTextarea from "@/components/MentionTextarea";
import { AtSign } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";
import { buildScriptMergeMap, applyScriptMerge } from "@/lib/script-merge";
import { recordLeadView } from "@/lib/recently-viewed";
import {
  useGetLead,
  getGetLeadQueryKey,
  useUpdateLead,
  useDeleteLead,
  useSendSms,
  useCreateAppointment,
  useUpdateAppointment,
  useListAppointments,
  useMarkLeadSale,
  useSetCallOutcome,
  getListLeadsQueryKey,
  getGetPipelineStatsQueryKey,
  getListAppointmentsQueryKey,
  getGetActivityDashboardQueryKey,
  customFetch,
} from "@workspace/api-client-react";

type CallOutcome =
  | "contacted"
  | "voicemail"
  | "no_answer"
  | "appointment_set"
  | "wrong_number";

type ActivityEntry = {
  id: number;
  type: "call_out" | "call_in" | "sms_out" | "sms_in" | "status_change" | "stage_change" | "policy_status_change" | "appointment_set";
  userId: string | null;
  userName: string;
  content: string | null;
  fromPhone: string | null;
  success: boolean;
  outcome: CallOutcome | null;
  createdAt: string;
};

type LeadStatus = "sold" | "in_progress" | "dead" | "cancelled";

type PolicyStatus = "issued_paid" | "approved" | "underwriting" | "denied" | "cancelled";

/** Visual config for each policy-status pill. Same shape as STATUS_META so
 *  the activity-feed renderer can read label + colors without duplicating
 *  the spreadsheet's color rules in two places. */
const POLICY_META: Record<PolicyStatus, { label: string; on: string; off: string; feedBg: string; feedDot: string }> = {
  issued_paid:  { label: "Issued Paid",  on: "bg-emerald-200 text-emerald-900 border-emerald-500 dark:bg-emerald-900/60 dark:text-emerald-100 dark:border-emerald-500", off: "bg-card text-foreground border-border hover:bg-emerald-50 dark:hover:bg-emerald-950/30", feedBg: "bg-emerald-50 dark:bg-emerald-950/30", feedDot: "text-emerald-600" },
  approved:     { label: "Approved",     on: "bg-green-200 text-green-900 border-green-500 dark:bg-green-900/60 dark:text-green-100 dark:border-green-500",            off: "bg-card text-foreground border-border hover:bg-green-50 dark:hover:bg-green-950/30",     feedBg: "bg-green-50 dark:bg-green-950/30",     feedDot: "text-green-600" },
  underwriting: { label: "Underwriting", on: "bg-yellow-200 text-yellow-900 border-yellow-500 dark:bg-yellow-900/50 dark:text-yellow-100 dark:border-yellow-500",       off: "bg-card text-foreground border-border hover:bg-yellow-50 dark:hover:bg-yellow-950/30",   feedBg: "bg-yellow-50 dark:bg-yellow-950/30",   feedDot: "text-yellow-600" },
  denied:       { label: "Denied",       on: "bg-rose-200 text-rose-900 border-rose-500 dark:bg-rose-900/60 dark:text-rose-100 dark:border-rose-500",                  off: "bg-card text-foreground border-border hover:bg-rose-50 dark:hover:bg-rose-950/30",       feedBg: "bg-rose-50 dark:bg-rose-950/30",       feedDot: "text-rose-600" },
  cancelled:    { label: "Cancelled",    on: "bg-rose-200 text-rose-900 border-rose-500 dark:bg-rose-900/60 dark:text-rose-100 dark:border-rose-500",                  off: "bg-card text-foreground border-border hover:bg-rose-50 dark:hover:bg-rose-950/30",       feedBg: "bg-rose-50 dark:bg-rose-950/30",       feedDot: "text-rose-600" },
};

/** Visual config for each status label. The same map drives the header
 *  badge, the toggle buttons, and the activity-feed entries so colors stay
 *  in sync if we ever rename. */
const STATUS_META: Record<LeadStatus, {
  label: string;
  icon: typeof CheckCircle2;
  // Tailwind utility groups for the resting + selected states.
  badgeClass: string;       // for the header pill
  buttonOff: string;        // unselected toggle button
  buttonOn: string;         // selected toggle button
  feedDot: string;          // small color dot in the activity feed
}> = {
  sold: {
    label: "Delivered",
    icon: CheckCircle2,
    badgeClass: "bg-green-100 text-green-700 border-green-300",
    buttonOff: "border-border bg-card hover:bg-green-50 text-foreground",
    buttonOn: "border-green-500 bg-green-50 ring-1 ring-green-300 text-green-700",
    feedDot: "text-green-600",
  },
  in_progress: {
    label: "In Progress",
    icon: Loader2,
    badgeClass: "bg-yellow-100 text-yellow-800 border-yellow-300",
    buttonOff: "border-border bg-card hover:bg-yellow-50 text-foreground",
    buttonOn: "border-yellow-500 bg-yellow-50 ring-1 ring-yellow-300 text-yellow-800",
    feedDot: "text-yellow-600",
  },
  dead: {
    label: "Dead",
    icon: XCircle,
    badgeClass: "bg-red-100 text-red-700 border-red-300",
    buttonOff: "border-border bg-card hover:bg-red-50 text-foreground",
    buttonOn: "border-red-500 bg-red-50 ring-1 ring-red-300 text-red-700",
    feedDot: "text-red-600",
  },
  cancelled: {
    label: "Cancelled",
    icon: XCircle,
    badgeClass: "bg-rose-100 text-rose-700 border-rose-300",
    buttonOff: "border-border bg-card hover:bg-rose-50 text-foreground",
    buttonOn: "border-rose-500 bg-rose-50 ring-1 ring-rose-300 text-rose-700",
    feedDot: "text-rose-600",
  },
};

/** Inline edit/delete controls for a stage_change activity row. Mirrors
 *  StatusActivityActions but for the pipeline stage. Only edits the
 *  historical row — does not change the lead's current stage. */
function StageActivityActions({
  activityId,
  current,
  onEdit,
  onDelete,
}: {
  activityId: number;
  current: string | null;
  onEdit: (stage: string | null) => void;
  onDelete: () => void;
}) {
  const value = current ?? "cleared";
  return (
    <div className="flex items-center gap-1 self-center shrink-0" data-testid={`stage-activity-actions-${activityId}`}>
      <Select
        value={value}
        onValueChange={(v) => onEdit(v === "cleared" ? null : v)}
      >
        <SelectTrigger className="h-7 w-[140px] text-xs px-2" aria-label="Change stage entry">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="New Lead">New Lead</SelectItem>
          <SelectItem value="Contacted">Contacted</SelectItem>
          <SelectItem value="Appt Set">Appt Set</SelectItem>
          <SelectItem value="Presented">Presented</SelectItem>
          <SelectItem value="Closed Won">Sold</SelectItem>
          <SelectItem value="Not Interested">Not Interested</SelectItem>
          <SelectItem value="cleared">Cleared</SelectItem>
        </SelectContent>
      </Select>
      <button
        type="button"
        onClick={() => {
          if (window.confirm("Delete this stage entry from the activity log?")) {
            onDelete();
          }
        }}
        className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors"
        aria-label="Delete stage entry"
        data-testid={`button-delete-stage-activity-${activityId}`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/** Inline edit/delete controls for a policy_status_change activity row.
 *  Mirrors StatusActivityActions but for the carrier-side policy label.
 *  Lets the agent re-tag, clear, or delete a stray entry from the audit
 *  log without touching the lead's current policyStatus. */
function PolicyStatusActivityActions({
  activityId,
  current,
  onEdit,
  onDelete,
}: {
  activityId: number;
  current: PolicyStatus | null;
  onEdit: (status: PolicyStatus | null) => void;
  onDelete: () => void;
}) {
  const value = current ?? "cleared";
  return (
    <div className="flex items-center gap-1 self-center shrink-0" data-testid={`policy-status-activity-actions-${activityId}`}>
      <Select
        value={value}
        onValueChange={(v) => onEdit(v === "cleared" ? null : (v as PolicyStatus))}
      >
        <SelectTrigger className="h-7 w-[140px] text-xs px-2" aria-label="Change policy status entry">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="issued_paid">Issued Paid</SelectItem>
          <SelectItem value="approved">Approved</SelectItem>
          <SelectItem value="underwriting">Underwriting</SelectItem>
          <SelectItem value="denied">Denied</SelectItem>
          <SelectItem value="cancelled">Cancelled</SelectItem>
          <SelectItem value="cleared">Cleared</SelectItem>
        </SelectContent>
      </Select>
      <button
        type="button"
        onClick={() => {
          if (window.confirm("Delete this policy status entry from the activity log?")) {
            onDelete();
          }
        }}
        className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors"
        aria-label="Delete policy status entry"
        data-testid={`button-delete-policy-status-activity-${activityId}`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/** Inline edit/delete controls for a status_change activity row. Lets the
 *  agent fix a mis-tagged "Marked as In Progress" by switching it to a
 *  different status (or clearing it) and remove stray entries from the
 *  audit log. Only edits the historical row — does not change the lead's
 *  current status. */
function StatusActivityActions({
  activityId,
  current,
  onEdit,
  onDelete,
}: {
  activityId: number;
  current: LeadStatus | null;
  onEdit: (status: LeadStatus | null) => void;
  onDelete: () => void;
}) {
  const value = current ?? "cleared";
  return (
    <div className="flex items-center gap-1 self-center shrink-0" data-testid={`status-activity-actions-${activityId}`}>
      <Select
        value={value}
        onValueChange={(v) => onEdit(v === "cleared" ? null : (v as LeadStatus))}
      >
        <SelectTrigger className="h-7 w-[120px] text-xs px-2" aria-label="Change status entry">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="sold">Delivered</SelectItem>
          <SelectItem value="in_progress">In Progress</SelectItem>
          <SelectItem value="dead">Dead</SelectItem>
          <SelectItem value="cleared">Cleared</SelectItem>
        </SelectContent>
      </Select>
      <button
        type="button"
        onClick={() => {
          if (window.confirm("Delete this status entry from the activity log?")) {
            onDelete();
          }
        }}
        className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors"
        aria-label="Delete status entry"
        data-testid={`button-delete-status-activity-${activityId}`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

type NoteMention = { userId: string; displayName: string };

type NoteEntry = {
  id: number;
  leadId: string;
  authorUserId: string;
  authorEmail: string;
  authorName: string;
  content: string;
  createdAt: string;
  mentions: NoteMention[];
};

const STAGES = ["New Lead", "Contacted", "Appt Set", "Presented", "Closed Won", "Not Interested"] as const;
// Display label override — the underlying stage value stays "Closed Won"
// for API/DB compatibility, but we show "Sold" everywhere in the UI.
const stageLabel = (s: string) => (s === "Closed Won" ? "Sold" : s);

export default function LeadDetail({
  leadIdProp,
  embedded = false,
  onClose,
}: {
  /** When rendered inside the global search overlay, the parent passes
   *  the id directly so we don't depend on the URL params. */
  leadIdProp?: string;
  /** Hides the "Back to Pipeline" link and routes "after delete" through
   *  onClose() so the overlay closes instead of navigating. */
  embedded?: boolean;
  onClose?: () => void;
} = {}) {
  const params = useParams<{ id: string }>();
  const id = leadIdProp ?? params.id;
  const [, navigate] = useLocation();
  const dismiss = () => {
    if (embedded) onClose?.();
    else navigate("/");
  };
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: lead, isLoading } = useGetLead(id!, {
    query: { queryKey: getGetLeadQueryKey(id!), enabled: !!id },
  });

  // Track this profile in the local "Recently Viewed" list surfaced
  // on the home dashboard. Fires once per id+name combination so a
  // rename mid-session refreshes the cached label without spamming
  // the list with duplicates.
  useEffect(() => {
    if (!id || !lead?.name) return;
    recordLeadView(id, lead.name);
  }, [id, lead?.name]);

  const { data: allAppts = [] } = useListAppointments({
    query: { queryKey: getListAppointmentsQueryKey() },
  });

  const appts = allAppts.filter(a => a.leadId === id);

  const updateMut = useUpdateLead();
  const deleteMut = useDeleteLead();
  const smsMut = useSendSms();
  const apptMut = useCreateAppointment();
  const updateApptMut = useUpdateAppointment();

  const [newNote, setNewNote] = useState("");
  const [newNoteMentionIds, setNewNoteMentionIds] = useState<string[]>([]);
  // Script reader: when a script is open, show its full content in a
  // big modal so the agent can read it comfortably while on a call.
  const [viewingScript, setViewingScript] = useState<{
    id: string;
    name: string;
    content: string;
    category?: string | null;
  } | null>(null);
  // When a script is open we auto-fill its merge tags (e.g. {name},
  // {coverage_amount}) with this lead's info. The agent can flip
  // back to the original wording with this toggle if they want to
  // see what fields would normally be substituted.
  const [showRawScript, setShowRawScript] = useState(false);
  // All scripts the agent has access to. Filtered by lead freshness so
  // Fresh leads see Fresh-Call scripts at the top, and Aged leads see
  // Aged-Lead scripts at the top.
  const { data: allScripts = [] } = useQuery({
    queryKey: ["scripts"],
    queryFn: () =>
      customFetch<Array<{
        id: string;
        name: string;
        content: string;
        category?: string | null;
        scope: "personal" | "team";
      }>>(`/api/scripts`),
  });

  const [smsMsg, setSmsMsg] = useState("");
  const [smsOpen, setSmsOpen] = useState(false);
  // Per-message channel override; defaults to the user's saved preference
  // when the dialog opens (see effect below).
  const [smsChannel, setSmsChannel] = useState<"twilio" | "sendblue">("twilio");
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 60_000,
  });
  // Keep the per-message toggle in sync with the saved preference until the
  // user explicitly overrides it inside the dialog.
  useEffect(() => {
    if (profile?.defaultMessageChannel) setSmsChannel(profile.defaultMessageChannel);
  }, [profile?.defaultMessageChannel]);
  const [apptOpen, setApptOpen] = useState(false);
  // Date and time are tracked separately so the dialog can show them
  // side-by-side (easier to edit on a phone). They're recombined into
  // an ISO-style "YYYY-MM-DDTHH:mm" string when we submit.
  const [apptDateOnly, setApptDateOnly] = useState("");
  const [apptTimeOnly, setApptTimeOnly] = useState("");
  const apptDate = apptDateOnly && apptTimeOnly ? `${apptDateOnly}T${apptTimeOnly}` : "";
  // Mirror the follow-up reminder UX: once a day is picked, snap focus
  // to the time dropdown so the agent can't miss the next required step.
  const apptTimeWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (apptOpen && apptDateOnly && !apptTimeOnly) {
      const id = requestAnimationFrame(() => {
        const sel = apptTimeWrapRef.current?.querySelector("select");
        sel?.focus();
      });
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [apptOpen, apptDateOnly, apptTimeOnly]);
  const [apptNotes, setApptNotes] = useState("");
  const [agentPhone, setAgentPhone] = useState("");
  const [apptMeetingLink, setApptMeetingLink] = useState("");

  // Sale-mark dialog: opens when the agent taps "Sold" or "Cancelled"
  // so they can enter the policy's annual premium. The mutation routes
  // through a dedicated endpoint that also stamps soldAt/cancelledAt.
  const markSaleMut = useMarkLeadSale();
  const [saleOpen, setSaleOpen] = useState(false);
  const [saleStatus, setSaleStatus] = useState<"sold" | "cancelled">("sold");
  const [salePremium, setSalePremium] = useState("");
  // Agents quote monthly premiums far more often than annual, so the
  // dialog defaults to "monthly" and we multiply by 12 on submit.
  const [premiumType, setPremiumType] = useState<"monthly" | "annual">("monthly");
  const [callPickerOpen, setCallPickerOpen] = useState(false);
  const [emailComposeOpen, setEmailComposeOpen] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [viewingSessionId, setViewingSessionId] = useState<string | null>(null);
  // After a call ends we pop a prompt asking the agent to tag the
  // outcome and optionally write a note. We capture the activityId
  // returned by /api/call (the call_out row for *this* call) so the
  // outcome PATCH targets the right row even if other calls happened
  // in parallel. activityId may be null if the call activity insert
  // failed — in that case the prompt still lets the agent leave a
  // note but disables outcome saving.
  const [postCallPrompt, setPostCallPrompt] = useState<
    null | { activityId: number | null; openedAt: number }
  >(null);
  // activityId for the *currently live* call, captured at start; we
  // forward it to the wrap-up prompt when the call ends.
  const [activeCallActivityId, setActiveCallActivityId] = useState<number | null>(null);

  // Inline edit mode for core contact fields. `draft` is null when not
  // editing; opening edit mode seeds it from the current lead.
  const [draft, setDraft] = useState<null | {
    name: string;
    phone: string;
    email: string;
    address: string;
    mortgageCompany: string;
    loanAmount: string;
  }>(null);

  // NOTE: every hook MUST be declared before the loading / not-found early
  // returns below — otherwise React throws "Rendered more hooks than during
  // the previous render" once the lead query resolves.
  const { data: activity = [] } = useQuery<ActivityEntry[]>({
    queryKey: ["lead-activity", id],
    queryFn: () => customFetch(`/api/leads/${id}/activity`),
    enabled: !!id,
    refetchInterval: 30_000,
  });

  const notesKey = ["lead-notes", id] as const;
  const { data: leadNotes = [] } = useQuery<NoteEntry[]>({
    queryKey: notesKey,
    queryFn: () => customFetch(`/api/leads/${id}/notes`),
    enabled: !!id,
  });

  const addNote = useMutation({
    mutationFn: (input: { content: string; mentionedUserIds: string[] }) =>
      customFetch(`/api/leads/${id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      setNewNote("");
      setNewNoteMentionIds([]);
      qc.invalidateQueries({ queryKey: notesKey });
    },
    onError: () => toast({ title: "Failed to add note", variant: "destructive" }),
  });

  const deleteNote = useMutation({
    mutationFn: (noteId: number) =>
      customFetch(`/api/leads/${id}/notes/${noteId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: notesKey }),
    onError: () => toast({ title: "Failed to delete note", variant: "destructive" }),
  });

  // Edit-in-place: tracks which note row is currently in edit mode plus
  // its draft buffer so we can save/cancel without a modal.
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editingNoteDraft, setEditingNoteDraft] = useState("");
  // Edit/delete for status_change activity rows (e.g. "Marked as
   // In Progress"). Editing rewrites the row's content; deleting
   // removes it from the audit log. Neither touches the lead's live
   // status — that stays with the dedicated status picker.
  const activityKey = ["lead-activity", id] as const;
  const editStatusActivity = useMutation({
    mutationFn: ({ activityId, status }: { activityId: number; status: LeadStatus | null }) =>
      customFetch(`/api/leads/${id}/activity/${activityId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: activityKey }),
    onError: () => toast({ title: "Failed to update status entry", variant: "destructive" }),
  });
  const deleteStatusActivity = useMutation({
    mutationFn: (activityId: number) =>
      customFetch(`/api/leads/${id}/activity/${activityId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: activityKey }),
    onError: () => toast({ title: "Failed to delete entry", variant: "destructive" }),
  });
  // Edit/delete for policy_status_change activity rows — mirrors the
  // status edit/delete flow above. Editing rewrites the row's content;
  // deleting removes it from the audit log. Neither touches the lead's
  // live policyStatus field.
  const editStageActivity = useMutation({
    mutationFn: ({ activityId, stage }: { activityId: number; stage: string | null }) =>
      customFetch(`/api/leads/${id}/activity/${activityId}/stage`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: activityKey }),
    onError: () => toast({ title: "Failed to update stage entry", variant: "destructive" }),
  });
  const editPolicyStatusActivity = useMutation({
    mutationFn: ({ activityId, policyStatus }: { activityId: number; policyStatus: PolicyStatus | null }) =>
      customFetch(`/api/leads/${id}/activity/${activityId}/policy-status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policyStatus }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: activityKey }),
    onError: () => toast({ title: "Failed to update policy status entry", variant: "destructive" }),
  });

  const editNote = useMutation({
    mutationFn: ({ noteId, content }: { noteId: number; content: string }) =>
      customFetch(`/api/leads/${id}/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      }),
    onSuccess: () => {
      setEditingNoteId(null);
      setEditingNoteDraft("");
      qc.invalidateQueries({ queryKey: notesKey });
    },
    onError: () => toast({ title: "Failed to save note", variant: "destructive" }),
  });

  // Plain bridged phone call — no AI coaching, no recording disclosure.
  // Twilio rings the agent's phone first, then connects to the lead.
  // Must be declared before the early returns below so React sees the
  // same number of hooks on every render (Rules of Hooks).
  const plainCallMut = useMutation({
    mutationFn: () =>
      customFetch<{ success: boolean; callSid: string; activityId?: number | null }>(
        `/api/call`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to: lead?.phone, leadId: id, coach: false }),
        },
      ),
    onSuccess: () => {
      toast({ title: "Calling your phone — answer to connect to the lead." });
      qc.invalidateQueries({ queryKey: ["lead-activity", id] });
      qc.invalidateQueries({ queryKey: getGetActivityDashboardQueryKey() });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Call failed";
      toast({ title: msg, variant: "destructive" });
    },
  });

  // Log a native (tel: link) call to the activity feed + dashboard without
  // going through Twilio. Fire-and-forget — the link still opens the
  // dialer immediately; we just make sure the call shows up in analytics.
  const logNativeCallMut = useMutation({
    mutationFn: () =>
      customFetch(`/api/leads/${id}/activity/log-call`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lead-activity", id] });
      qc.invalidateQueries({ queryKey: getGetActivityDashboardQueryKey() });
    },
  });

  if (isLoading) return <div className="flex items-center justify-center h-64 text-muted-foreground text-sm">Loading...</div>;
  if (!lead) return <div className="flex items-center justify-center h-64 text-muted-foreground text-sm">Lead not found</div>;

  const submitNote = () => {
    const content = newNote.trim();
    if (!content) return;
    // If the user wiped all `@` tokens out of the text, drop the mentions too.
    const hasAnyAtToken = /(^|\s)@\S/.test(newNote);
    const mentionedUserIds = hasAnyAtToken ? newNoteMentionIds : [];
    addNote.mutate({ content, mentionedUserIds });
  };

  // Merge notes + call/SMS activity into one chronological feed (newest first).
  // Tagged unions let us render each item with the right icon + content.
  type FeedItem =
    | { kind: "note"; createdAt: string; data: NoteEntry }
    | { kind: "activity"; createdAt: string; data: ActivityEntry }
    | { kind: "legacyNote"; createdAt: string; content: string };

  // The most recent outcome (status_change) gets pinned to the very top
  // of the feed regardless of when it was logged, so an agent can see at
  // a glance whether the lead is Sold / In Progress / Dead. We pluck it
  // out here and exclude it from the chronological list below to avoid
  // showing the same row twice.
  const sortedStatusChanges = [...activity]
    .filter((a) => a.type === "status_change")
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const pinnedOutcome = sortedStatusChanges[0] ?? null;

  const feed: FeedItem[] = [
    ...leadNotes.map<FeedItem>((n) => ({ kind: "note", createdAt: n.createdAt, data: n })),
    ...activity
      .filter((a) => !pinnedOutcome || a.id !== pinnedOutcome.id)
      .map<FeedItem>((a) => ({ kind: "activity", createdAt: a.createdAt, data: a })),
  ];
  // Preserve any legacy free-text note that was saved before the threaded
  // notes UI existed, so we don't silently lose data. Shown as the oldest
  // entry, read-only, with a small "imported" badge.
  if ((lead.notes ?? "").trim()) {
    feed.push({
      kind: "legacyNote",
      // Use the lead's createdAt so it sorts to the bottom (oldest).
      createdAt: lead.createdAt ?? new Date(0).toISOString(),
      content: lead.notes!,
    });
  }
  feed.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: getGetLeadQueryKey(id!) });
    qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetPipelineStatsQueryKey() });
  };

  /** Stage and Outcome are paired — picking a stage that implies an outcome
   *  (Closed Won → Sold, Not Interested → Dead) flips the outcome too, and
   *  moving back to a working stage clears any terminal outcome. */
  const changeStage = (stage: string) => {
    const cur = ((lead as unknown as { status?: LeadStatus | null }).status ?? null) as LeadStatus | null;
    if (stage === "Closed Won") {
      // Need a premium amount — route through the same dialog the Outcome
      // button uses so the dashboard sees the sale.
      if (cur !== "sold" && cur !== "cancelled") {
        const existingCents = (lead as unknown as { annualPremiumCents?: number | null }).annualPremiumCents;
        setPremiumType("monthly");
        setSalePremium(existingCents != null ? (existingCents / 100 / 12).toFixed(2) : "");
        setSaleStatus("sold");
        setSaleOpen(true);
        return;
      }
    }
    let nextStatus: LeadStatus | null | undefined;
    if (stage === "Not Interested" && cur !== "dead") {
      nextStatus = "dead";
    } else if (stage !== "Closed Won" && stage !== "Not Interested" &&
               (cur === "sold" || cur === "dead" || cur === "cancelled")) {
      nextStatus = null;
    }
    updateMut.mutate(
      { id: id!, data: { stage: stage as any, ...(nextStatus !== undefined ? { status: nextStatus } : {}) } as any },
      {
        onSuccess: () => {
          invalidate();
          qc.invalidateQueries({ queryKey: ["lead-activity", id] });
        },
      },
    );
  };

  /** Click a status pill: tap the active one again to clear, or pick a
   *  different one to switch. Server logs a `status_change` activity row
   *  for the timeline whenever the value actually changes. */
  const currentStatus = ((lead as unknown as { status?: LeadStatus | null }).status ?? null) as LeadStatus | null;
  const setStatus = (next: LeadStatus) => {
    const value = currentStatus === next ? null : next;
    // Keep pipeline stage in sync with the outcome the user just picked.
    let nextStage: string | undefined;
    if (value === "dead" && lead.stage !== "Not Interested") nextStage = "Not Interested";
    else if (value === "in_progress" && (lead.stage === "Closed Won" || lead.stage === "Not Interested")) nextStage = "Contacted";
    else if (value === null && (lead.stage === "Closed Won" || lead.stage === "Not Interested")) nextStage = "Contacted";
    updateMut.mutate(
      // `null` is meaningful here (toggle off) — the API treats undefined
      // as "don't touch" and null as "clear it".
      { id: id!, data: { status: value, ...(nextStage ? { stage: nextStage as any } : {}) } as any },
      {
        onSuccess: () => {
          invalidate();
          qc.invalidateQueries({ queryKey: ["lead-activity", id] });
          toast({
            title: value
              ? `Marked as ${STATUS_META[value].label}`
              : "Status cleared",
          });
        },
        onError: () => toast({ title: "Failed to update status", variant: "destructive" }),
      },
    );
  };

  const startEdit = () => {
    setDraft({
      name: lead.name ?? "",
      phone: lead.phone ?? "",
      email: (lead as { email?: string | null }).email ?? "",
      address: lead.address ?? "",
      mortgageCompany: lead.mortgageCompany ?? "",
      loanAmount: lead.loanAmount ?? "",
    });
  };

  const cancelEdit = () => setDraft(null);

  const saveEdit = () => {
    if (!draft) return;
    const trimmedName = draft.name.trim();
    const trimmedPhone = draft.phone.trim();
    if (!trimmedName || !trimmedPhone) {
      toast({ title: "Name and phone are required", variant: "destructive" });
      return;
    }
    const trimmedEmail = draft.email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      toast({ title: "Enter a valid email address", variant: "destructive" });
      return;
    }
    updateMut.mutate(
      {
        id: id!,
        data: {
          name: trimmedName,
          phone: trimmedPhone,
          email: trimmedEmail,
          address: draft.address.trim(),
          mortgageCompany: draft.mortgageCompany.trim(),
          loanAmount: draft.loanAmount.trim(),
        },
      },
      {
        onSuccess: () => {
          invalidate();
          setDraft(null);
          toast({ title: "Lead updated" });
        },
        onError: () => toast({ title: "Failed to save", variant: "destructive" }),
      }
    );
  };

  const doSms = () => {
    smsMut.mutate(
      { data: { to: lead.phone, message: smsMsg, leadId: id, channel: smsChannel } },
      {
        onSuccess: () => { toast({ title: "SMS sent!" }); setSmsOpen(false); setSmsMsg(""); },
        onError: () => toast({ title: "SMS failed", variant: "destructive" }),
      }
    );
  };

  const doCall = () => {
    if (!lead?.phone) return;
    plainCallMut.mutate();
  };
  const doAiCall = () => setCallPickerOpen(true);

  const scheduleAppt = () => {
    if (!apptDate || !agentPhone) return;
    apptMut.mutate(
      {
        data: {
          id: crypto.randomUUID(),
          leadId: id!,
          leadName: lead.name,
          phone: lead.phone,
          address: lead.address ?? "",
          date: apptDate,
          notes: apptNotes,
          agentPhone,
          meetingLink: apptMeetingLink,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "Appointment scheduled!" });
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
          setApptOpen(false);
          setApptDateOnly(""); setApptTimeOnly("");
          setApptNotes(""); setAgentPhone(""); setApptMeetingLink("");
          // Server already bumps the lead's stage to "Appt Set" inside
          // POST /appointments. Re-flipping it from the client would log
          // a redundant "Moved to Appt Set" row right next to the
          // "Appointment set for ..." entry. Just refetch the lead.
          qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
          qc.invalidateQueries({ queryKey: ["lead", id] });
        },
        onError: () => toast({ title: "Failed to schedule", variant: "destructive" }),
      }
    );
  };

  const doDelete = () => {
    if (!confirm("Delete this lead?")) return;
    deleteMut.mutate(
      { id: id! },
      {
        onSuccess: () => {
          invalidate();
          dismiss();
        },
      }
    );
  };


  return (
    <div className={cn(
      "bg-muted/40 dark:bg-background h-full sm:h-auto flex flex-col",
      embedded
        ? "px-0 py-0 sm:px-6 sm:py-6"
        : "min-h-screen -mx-4 -my-4 sm:-mx-6 sm:-my-6 px-0 py-0 sm:px-6 sm:py-6",
    )}><div className="w-full max-w-2xl mx-auto flex-1 flex flex-col">
      {/* Back — hidden when this view is rendered inside the global
          search overlay, since the dialog already provides its own
          dismiss control and there's no underlying route to return to. */}
      {!embedded && (
        <button onClick={() => navigate("/")} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-5 px-4 sm:px-0 pt-4 sm:pt-0 transition-colors">
          <ArrowLeft className="w-4 h-4" />
          Back to Pipeline
        </button>
      )}

      {/* ── One unified card ─────────────────────────────────────────────
           Everything from the profile through the lead-info, insurance,
           and past-calls sections lives inside a single rounded card so
           the page reads as one calm surface against the background.
           Sections are separated by hairline dividers — no colored
           borders or gradients. */}
      <div className="sm:rounded-2xl bg-card shadow-md flex-1 sm:flex-none flex flex-col overflow-hidden sm:mb-5">

        {/* Profile header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 px-4 sm:px-5 pt-12 sm:pt-5 pb-4">
        {draft ? (
          <div className="flex-1 space-y-2">
            <Input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Full name"
              className="text-2xl font-bold h-auto py-1.5"
              autoFocus
            />
            <Input
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              placeholder="Phone number"
              type="tel"
            />
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              {/* The lead name itself is the edit affordance — click it
                  to drop into the inline editor (replaces the old
                  separate "Edit" button in the top-right column). */}
              <button
                type="button"
                onClick={startEdit}
                className="text-2xl font-bold text-foreground text-left hover:underline underline-offset-4 decoration-2 decoration-violet-500/60 cursor-pointer"
                title="Edit lead"
                data-testid="lead-name-edit"
              >
                {lead.name}
              </button>
              {/* Note: the Fresh / Aged label dropdown used to live here.
                  Removed per agent preference — freshness is now set once
                  at import time (the label assigned when the lead was
                  imported), and the script picker uses that value
                  directly so the agent doesn't have to maintain it. */}
              {/* Header status pill — same color/icon as the toggle buttons
                  below so the agent always sees the current outcome at a
                  glance, even if they scroll past the controls. */}
              {currentStatus && (() => {
                const meta = STATUS_META[currentStatus];
                const Icon = meta.icon;
                return (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border ${meta.badgeClass}`}
                    data-testid="lead-status-badge"
                  >
                    <Icon className="w-3 h-3" />
                    {meta.label}
                  </span>
                );
              })()}
            </div>
            <p className="text-muted-foreground inline-flex items-center gap-1 flex-wrap">
              {(() => {
                // Imports often cram multiple phone numbers (and a trailing
                // tag like "(TPS)") into a single string. Pull out every
                // phone-shaped run so each gets its own clickable row +
                // SMS button instead of rendering as one giant link.
                // Pull the digits out of every phone-shaped run and drop
                // any trailing letter tags like "(TPS)" — display should
                // be a clean number only.
                const re = /\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g;
                const matches: { display: string; digits: string }[] = [];
                let m: RegExpExecArray | null;
                while ((m = re.exec(lead.phone)) !== null) {
                  const digits = m[0].replace(/\D/g, "");
                  const display = digits.length === 10
                    ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
                    : m[0].trim();
                  matches.push({ display, digits });
                }
                const phones = matches.length > 0
                  ? matches
                  : [{
                      display: lead.phone.replace(/[A-Za-z()]/g, "").trim(),
                      digits: lead.phone.replace(/[^\d+]/g, ""),
                    }];
                return (
                  <span className="flex flex-col gap-0.5">
                    {phones.map((p, i) => (
                      <span key={i} className="inline-flex items-center gap-1">
                        <a
                          href={`tel:${p.digits}`}
                          className="inline-flex items-center gap-1.5 text-base font-semibold text-green-600 dark:text-green-400 hover:underline underline-offset-2"
                          data-testid={i === 0 ? "lead-phone-link" : `lead-phone-link-${i}`}
                          onClick={() => i === 0 && logNativeCallMut.mutate()}
                        >
                          <Phone className="w-4 h-4" />
                          {p.display}
                        </a>
                        <a
                          href={`sms:${p.digits}`}
                          className="ml-1 inline-flex items-center justify-center w-6 h-6 rounded-full text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors"
                          aria-label="Text this number"
                          title="Text this number"
                          data-testid={i === 0 ? "lead-phone-sms-link" : `lead-phone-sms-link-${i}`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </a>
                      </span>
                    ))}
                  </span>
                );
              })()}
              {(() => {
                // Compute and surface the lead's age right next to the
                // phone so the agent sees it at a glance without
                // expanding the Customer Details section. Prefer DOB
                // (always current); fall back to the imported free-text
                // `age` field for spreadsheet imports that recorded
                // "age at the time" without a birthday.
                const dob = (lead as { dateOfBirth?: string | null }).dateOfBirth;
                let age: number | null = null;
                if (dob) {
                  const d = new Date(dob);
                  if (!Number.isNaN(d.getTime())) {
                    const now = new Date();
                    let a = now.getFullYear() - d.getFullYear();
                    const m = now.getMonth() - d.getMonth();
                    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
                    if (a > 0 && a < 130) age = a;
                  }
                }
                if (age == null) {
                  const raw = (lead as { age?: string | null }).age;
                  const parsed = raw ? parseInt(String(raw).replace(/[^0-9]/g, ""), 10) : NaN;
                  if (Number.isFinite(parsed) && parsed > 0 && parsed < 130) age = parsed;
                }
                if (age == null) return null;
                return (
                  <span className="ml-2 text-xs" data-testid="lead-age">
                    · Age {age}
                  </span>
                );
              })()}
            </p>
            {/* Policy summary strip — only renders when at least one of
                carrier / application date / premium is populated (i.e.
                this is a sold lead or one with an existing policy on
                file). Sits directly under the name+phone line so the
                agent sees the policy details at a glance, before
                drilling into Customer Details. */}
            {(() => {
              const carrier = (lead as { carrier?: string | null }).carrier?.trim();
              const appDate = (lead as { applicationDate?: string | null }).applicationDate?.trim();
              const premium =
                (lead as { premiumAmount?: string | null }).premiumAmount?.trim() ||
                (() => {
                  const cents = (lead as { annualPremiumCents?: number | null }).annualPremiumCents;
                  return cents && cents > 0
                    ? `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : "";
                })();
              const product = (lead as { productType?: string | null }).productType?.trim();
              if (!carrier && !appDate && !premium && !product) return null;

              let appDateLabel = appDate ?? "";
              if (appDate) {
                const d = new Date(appDate);
                if (!Number.isNaN(d.getTime())) {
                  appDateLabel = d.toLocaleDateString([], {
                    month: "short", day: "numeric", year: "numeric",
                  });
                }
              }

              // Pills moved to the top-right column (next to Edit / AI
              // Live Script) so the policy details sit in their own
              // stacked block instead of wrapping under the lead name.
              void carrier; void appDateLabel; void premium; void product;
              return null;
            })()}
            {/* Address — surfaces the mailing/property address right in
                the header so the agent sees it without expanding Customer
                Details. Only renders when the lead actually has one. */}
            {(() => {
              const addr = (lead as { address?: string | null }).address?.trim();
              if (!addr) return null;
              return (
                <p
                  className="text-sm text-muted-foreground mt-1 flex items-start gap-1.5"
                  data-testid="lead-address"
                >
                  <MapPin className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  <span>{addr}</span>
                </p>
              );
            })()}
            {/* Email — clickable, opens the email composer. Mirrors the
                old Lead Info row so the agent can fire off an email without
                hunting for it. */}
            {(lead as { email?: string | null }).email?.trim() && (
              <p
                className="text-sm text-muted-foreground mt-1 flex items-start gap-1.5"
                data-testid="lead-email"
              >
                <Mail className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                <button
                  type="button"
                  onClick={() => setEmailComposeOpen(true)}
                  className="text-left hover:text-primary hover:underline underline-offset-2 break-all"
                  data-testid="lead-email-link"
                >
                  {(lead as { email?: string }).email}
                </button>
              </p>
            )}
            {/* Mortgage company — pulled into the header so it sits next
                to the address/email instead of buried in a side panel. */}
            {lead.mortgageCompany?.trim() && (
              <p
                className="text-sm text-muted-foreground mt-1 flex items-start gap-1.5"
                data-testid="lead-mortgage"
              >
                <Building2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                <span>{lead.mortgageCompany}</span>
              </p>
            )}
            {/* Loan amount — same row treatment as mortgage company. */}
            {lead.loanAmount?.trim() && (
              <p
                className="text-sm text-muted-foreground mt-1 flex items-start gap-1.5"
                data-testid="lead-loan"
              >
                <Banknote className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                <span>{lead.loanAmount}</span>
              </p>
            )}
            {/* Lead-age line: shows when this lead first landed in the CRM,
                plus a plain-English "X days ago" so the agent can tell at a
                glance how stale it is without doing math on the date. */}
            {lead.createdAt && (() => {
              const created = new Date(lead.createdAt);
              if (Number.isNaN(created.getTime())) return null;
              const diffMs = Date.now() - created.getTime();
              const days = Math.max(0, Math.floor(diffMs / 86_400_000));
              const ageLabel =
                days === 0 ? "today" :
                days === 1 ? "1 day old" :
                days < 30 ? `${days} days old` :
                days < 365 ? `${Math.floor(days / 30)} mo old` :
                `${(days / 365).toFixed(1)} yr old`;
              const dateStr = created.toLocaleDateString([], {
                month: "short", day: "numeric", year: "numeric",
              });
              return (
                <p
                  className="text-xs text-muted-foreground/80 mt-1 flex items-center gap-1.5"
                  data-testid="lead-created-at"
                >
                  <CalendarIcon className="w-3 h-3" />
                  Lead added {dateStr} · {ageLabel}
                </p>
              );
            })()}
          </div>
        )}
        {/* Quick-glance info column — sits between the name/phone block
            and the Edit/AI buttons. Only renders the rows that actually
            have data so we never show empty placeholders. */}
        {!draft && (() => {
          // State — pulled from the free-text address (US format
          // "..., City, ST ZIP" or "..., City, ST").
          const addr = (lead as { address?: string | null }).address ?? "";
          const stateMatch = addr.match(/,\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/);
          const stateAbbr = stateMatch?.[1] ?? "";

          // Age — DOB first, then imported free-text age.
          const dob = (lead as { dateOfBirth?: string | null }).dateOfBirth;
          let age: number | null = null;
          if (dob) {
            const d = new Date(dob);
            if (!Number.isNaN(d.getTime())) {
              const now = new Date();
              let a = now.getFullYear() - d.getFullYear();
              const m = now.getMonth() - d.getMonth();
              if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
              if (a > 0 && a < 130) age = a;
            }
          }
          if (age == null) {
            const raw = (lead as { age?: string | null }).age;
            const parsed = raw ? parseInt(String(raw).replace(/[^0-9]/g, ""), 10) : NaN;
            if (Number.isFinite(parsed) && parsed > 0 && parsed < 130) age = parsed;
          }

          const carrier = (lead as { carrier?: string | null }).carrier?.trim() ?? "";
          const premium =
            (lead as { premiumAmount?: string | null }).premiumAmount?.trim() ||
            (() => {
              const cents = (lead as { annualPremiumCents?: number | null }).annualPremiumCents;
              return cents && cents > 0
                ? `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
                : "";
            })();

          // Application date — format ISO/parsable date as "Mon D, YYYY";
          // fall back to the raw string for free-text imports.
          const appDateRaw = (lead as { applicationDate?: string | null }).applicationDate?.trim() ?? "";
          let appDateLabel = "";
          if (appDateRaw) {
            // Imports often store the date as a free-text string like
            // "December 28th, 2026" which Date can't parse. Strip the
            // ordinal suffix (st/nd/rd/th) first so we can normalise to
            // an all-digits M/D/YYYY format.
            const cleaned = appDateRaw.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1");
            const d = new Date(cleaned);
            appDateLabel = !Number.isNaN(d.getTime())
              ? d.toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" })
              : appDateRaw;
          }

          const product = (lead as { productType?: string | null }).productType?.trim() ?? "";

          if (!stateAbbr && age == null && !carrier && !premium && !appDateLabel) return null;

          return (
            <div
              className="hidden sm:flex flex-col items-end gap-1.5 text-sm flex-shrink-0 ml-auto pr-2 mt-1"
              data-testid="lead-quickinfo"
            >
              {stateAbbr && (
                <div className="text-foreground" data-testid="lead-quickinfo-state">
                  <span className="text-muted-foreground">State </span>
                  <span className="font-semibold">{stateAbbr}</span>
                </div>
              )}
              {age != null && (
                <div className="text-foreground" data-testid="lead-quickinfo-age">
                  <span className="text-muted-foreground">Age </span>
                  <span className="font-semibold">{age}</span>
                </div>
              )}
              {/* Pills now fit their content (no fixed width) and right-pad
                   so the label sits a touch in from the right edge.
                   Right-alignment is handled by items-end on the column. */}
              {carrier && (
                <span
                  className="inline-flex items-center gap-2 text-blue-800 dark:text-blue-300 text-lg font-semibold"
                  data-testid="lead-carrier-pill"
                >
                  <Shield className="w-4 h-4 flex-shrink-0" />
                  <span>{carrier}</span>
                </span>
              )}
              {premium && (
                <span
                  className="inline-flex items-center gap-2 text-yellow-600 dark:text-yellow-300 text-lg font-semibold"
                  data-testid="lead-premium-pill"
                >
                  <DollarSign className="w-4 h-4 flex-shrink-0" />
                  <span>
                    {premium}<span className="opacity-70">/AP</span>
                  </span>
                </span>
              )}
              {appDateLabel && (
                <span
                  className="inline-flex items-center gap-2 text-violet-700 dark:text-violet-300 text-lg font-semibold"
                  data-testid="lead-appdate-pill"
                >
                  <CalendarIcon className="w-4 h-4 flex-shrink-0" />
                  <span>Applied {appDateLabel}</span>
                </span>
              )}
            </div>
          );
        })()}
        <div className="flex gap-2 flex-shrink-0">
          {draft ? (
            // Delete only surfaces while the agent is in edit mode — that
            // way you can't wipe a lead with a single accidental tap from
            // the read-only view; you have to deliberately enter edit
            // first. Cancel / Save sit on the right as usual.
            <>
              <Button
                size="sm"
                variant="destructive"
                onClick={doDelete}
                disabled={updateMut.isPending || deleteMut.isPending}
                data-testid="button-delete-lead"
              >
                <Trash2 className="w-4 h-4 mr-1" />
                Delete
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={cancelEdit}
                disabled={updateMut.isPending}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={saveEdit}
                disabled={updateMut.isPending || !draft.name.trim() || !draft.phone.trim()}
              >
                <Check className="w-4 h-4 mr-1" />
                {updateMut.isPending ? "Saving..." : "Save"}
              </Button>
            </>
          ) : null}
        </div>
        </div>{/* end header flex */}

        {/* Edit-mode notice */}
        {draft && (
          <div className="mx-4 sm:mx-5 mb-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            Save your changes to enable Call, SMS, and Schedule actions.
          </div>
        )}

        {/* Action buttons */}
        <div className="px-4 sm:px-5 py-3 flex gap-2 border-t border-border">
          {/* Call button matches SMS / Schedule — transparent outline by
              default, only fills blue on hover so it doesn't dominate the
              row as the lone primary CTA. */}
          <Button
            variant="outline"
            onClick={doCall}
            className="flex-1 hover:bg-green-600 hover:text-white hover:border-green-600 dark:hover:bg-green-600 dark:hover:border-green-600 [&:hover_svg]:text-white"
            disabled={!!draft}
          >
            <Phone className="w-4 h-4 mr-2 text-green-600 dark:text-green-400" />
            Call
          </Button>
          <Button
            variant="outline"
            onClick={() => setSmsOpen(true)}
            className="flex-1 hover:bg-blue-600 hover:text-white hover:border-blue-600 dark:hover:bg-blue-600 dark:hover:border-blue-600 [&:hover_svg]:text-white"
            disabled={!!draft}
          >
            <MessageSquare className="w-4 h-4 mr-2 text-blue-600 dark:text-blue-400" />
            SMS
          </Button>
          <Button
            variant="outline"
            onClick={() => setApptOpen(true)}
            data-tour="schedule-appt"
            className="flex-1 hover:bg-red-600 hover:text-white hover:border-red-600 dark:hover:bg-red-600 dark:hover:border-red-600 [&:hover_svg]:text-white"
            disabled={!!draft}
          >
            <CalendarIcon className="w-4 h-4 mr-2 text-red-600 dark:text-red-400" />
            Schedule
          </Button>
        </div>

      {/* Call Scripts — quick-access reading panel tailored to this lead.
          The lead's freshness label (Fresh / Aged) selects which group
          appears expanded by default. Tapping any script opens it in a
          big readable modal so the agent can follow along on a call. */}
      {(() => {
        const isAged = (lead.freshness ?? "fresh") === "aged";
        // Bucket the scripts the same way the Scripts page does: fresh,
        // aged, objections (by name prefix), auto-reply, then customs.
        const fresh: typeof allScripts = [];
        const aged: typeof allScripts = [];
        const objections: typeof allScripts = [];
        const autoReply: typeof allScripts = [];
        const others: typeof allScripts = [];
        for (const s of allScripts) {
          if (/^\s*objection\b/i.test(s.name)) objections.push(s);
          else if (s.category === "fresh_outreach") fresh.push(s);
          else if (s.category === "aged_outreach") aged.push(s);
          else if (s.category === "auto_reply_system") autoReply.push(s);
          else others.push(s);
        }
        const primaryGroup = isAged
          ? { label: "Aged Lead Scripts", items: aged, accent: "amber" as const }
          : { label: "Fresh Call Scripts", items: fresh, accent: "emerald" as const };
        const secondary = isAged
          ? { label: "Fresh Call Scripts", items: fresh }
          : { label: "Aged Lead Scripts", items: aged };
        const totalRelevant =
          primaryGroup.items.length + secondary.items.length + objections.length + autoReply.length + others.length;
        if (totalRelevant === 0) return null;
        const ScriptButton = (s: (typeof allScripts)[number]) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setViewingScript(s)}
            className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg border bg-card hover:bg-muted/60 transition-colors group"
            data-testid={`open-script-${s.id}`}
            title="Open script in a bigger reader"
          >
            <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <span className="text-sm text-foreground truncate flex-1">{s.name}</span>
            <Maximize2 className="w-3.5 h-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
          </button>
        );
        // Compact one-row layout: tiny header label on the left, the
        // primary script as a small pill, then a "+N more" dropdown that
        // exposes everything else without taking vertical space. Keeps
        // the Activity Timeline visible immediately below the action row.
        const otherCount =
          secondary.items.length + objections.length + autoReply.length + others.length;
        const primaryExtras = primaryGroup.items.slice(1);
        // Compact square chip: bubble stays neutral, only the letters
        // wear a very light red so the script stands out without
        // shouting. Square corners (rounded-sm) per UX request.
        const pillLabel = isAged ? "Aged Script" : "Fresh Script";
        return (
          <div className="px-4 sm:px-5 py-2 flex items-center gap-2 flex-wrap border-t sm:border-t-0 border-border">
            <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide m-0 hidden sm:block">
              Script
            </Label>
            {/* Single Select picker styled to match the Pipeline Stage
                selector. Picking any script opens the big reader modal. */}
            <Select
              value=""
              onValueChange={(id) => {
                // Special pseudo-script: the AI Live Script toggle. Picking
                // it opens the AI call picker (same handler as the old
                // dedicated button in the top-right column).
                if (id === "__ai_live__") {
                  doAiCall();
                  return;
                }
                const found = allScripts.find((s) => s.id === id);
                if (found) setViewingScript(found);
              }}
            >
              <SelectTrigger
                className="h-8 w-[220px] text-xs"
                data-testid="select-script-top"
              >
                <SelectValue
                  placeholder={
                    primaryGroup.items.length === 0
                      ? `No ${pillLabel.toLowerCase()} yet`
                      : primaryGroup.items[0].name
                  }
                />
              </SelectTrigger>
              <SelectContent className="max-h-[60vh]">
                {/* AI Live Script — pinned to the top so the agent can
                    flip on the live coach right from the same dropdown
                    they pick a script from. */}
                <SelectGroup>
                  <SelectItem
                    value="__ai_live__"
                    disabled={!!draft}
                    data-testid="select-script-ai-live"
                  >
                    <span className="inline-flex items-center gap-1.5 text-violet-600 dark:text-violet-300 font-semibold">
                      <Sparkles className="w-3.5 h-3.5" />
                      AI Live Script
                    </span>
                  </SelectItem>
                </SelectGroup>
                {primaryGroup.items.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      {primaryGroup.label}
                    </SelectLabel>
                    {primaryGroup.items.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {secondary.items.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      {secondary.label}
                    </SelectLabel>
                    {secondary.items.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {objections.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      Objection Rebuttals
                    </SelectLabel>
                    {objections.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {autoReply.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      Auto-Reply Prompts
                    </SelectLabel>
                    {autoReply.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {others.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      Other
                    </SelectLabel>
                    {others.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
          </div>
        );
      })()}

      {/* Status toggles — color-coded outcome the agent sets the moment they
          know how the lead landed. Tap the active one again to clear. Each
          flip is logged in the activity timeline below.
          Sold / Cancelled are special: they open a small modal to capture
          the policy's annual premium, which feeds the Dashboard's roll-up. */}
      {/* Unified Activity — composer + chronological feed of notes/calls/texts.
          Styled to visually pop off the rest of the lead page (which uses
          plain card panels): heavier border on the left, a subtle
          indigo→sky gradient header band, and a tinted body so the eye
          lands here first when an agent opens a lead. */}
      <div>
        <div className="px-4 sm:px-5 pt-4 pb-4 border-t sm:border-t-0 border-border">

        {/* Pipeline Stage — small right-aligned selector that sits
            directly above the notes panel. Drives all lifecycle
            behavior (Closed Won routes through the sale dialog, etc.). */}
        <div className="flex items-center justify-between sm:justify-end gap-2 mb-2">
          <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide m-0 sm:hidden">
            Stage
          </Label>
          <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide m-0 hidden sm:block">
            Pipeline Stage
          </Label>
          <Select value={lead.stage} onValueChange={changeStage}>
            <SelectTrigger className="h-8 w-[180px] text-xs" data-testid="select-stage-top">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STAGES.map(s => <SelectItem key={s} value={s}>{stageLabel(s)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {(() => {
          const cents = (lead as unknown as { annualPremiumCents?: number | null }).annualPremiumCents;
          if (cents == null || (currentStatus !== "sold" && currentStatus !== "cancelled")) return null;
          const dollars = cents / 100;
          const fmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: dollars % 1 === 0 ? 0 : 2 });
          return (
            <p className="mb-2 text-right text-xs text-muted-foreground" data-testid="sale-premium-display">
              Annual premium recorded:{" "}
              <span className="font-semibold text-foreground">{fmt.format(dollars)}</span>
            </p>
          );
        })()}

        {/* Notes + activity feed — wrapped in a single violet-bordered
            surface so the composer and the entries below it read as one
            connected panel (no gap between them). Composer sits at the
            top, separated from the feed by a hairline divider. */}
        <div className="rounded-lg overflow-hidden mb-3">
        <div className="bg-transparent p-3">
          <div className="flex items-center gap-2 mb-2">
            <Label className="text-sm font-extrabold text-foreground flex items-center gap-1.5 m-0">
              <StickyNote className="w-3.5 h-3.5" />
              Notes
            </Label>
          </div>
          <MentionTextarea
            value={newNote}
            onChange={setNewNote}
            mentionedUserIds={newNoteMentionIds}
            onMentionedUserIdsChange={setNewNoteMentionIds}
            onSubmit={submitNote}
            placeholder="Write A Note Or @Tag"
            rows={4}
            className="min-h-[96px]"
          />
          {/* Action row — calendar + send aligned to the bottom-right
              edge of the textarea, both same square size. */}
          <div className="flex justify-end items-center gap-2 mt-2">
            <LeadSchedulePopover leadId={id!} onOpenAppointment={() => setApptOpen(true)} />
            <Button
              size="sm"
              className="h-10 w-10 p-0 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200 border border-blue-300 dark:border-blue-700 transition-colors hover:bg-blue-300 hover:text-blue-900 hover:border-blue-500 dark:hover:bg-blue-700 dark:hover:text-white dark:hover:border-blue-400"
              onClick={submitNote}
              disabled={!newNote.trim() || addNote.isPending}
            >
              <Send className="w-5 h-5" />
            </Button>
          </div>
          {/* Compact list of any upcoming reminders, surfaced right under
              the composer so the agent sees pending pings without a
              separate slab. Empty list renders nothing. */}
          <div className="mt-2">
            <LeadFollowUpTasks leadId={id!} />
          </div>
        </div>

        {/* Lifecycle controls moved BELOW the feed — see the
            data-testid="lifecycle-controls" block further down. The feed
            now sits directly under the note composer so the agent reads
            the most recent activity without scrolling past stage/outcome
            toggles every time. */}

        <div className="bg-transparent p-3">
        {/* Pinned upcoming appointments — incomplete bookings whose time
            hasn't passed yet, rendered at the very top so the agent
            always sees what's next. Once marked complete (or its time
            passes and it falls off this filter), the matching
            "appointment_set" activity entry already exists in the feed
            below, so the booking is preserved in the activity log. */}
        {(() => {
          const nowMs = Date.now();
          const upcoming = appts
            .filter(a => !a.completedAt && new Date(a.date).getTime() >= nowMs)
            .sort((x, y) => new Date(x.date).getTime() - new Date(y.date).getTime());
          if (upcoming.length === 0) return null;
          return (
            <div className="space-y-2 mb-2">
              {upcoming.map(a => (
                <div
                  key={`upcoming-appt-${a.id}`}
                  className="flex items-start gap-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3"
                  data-testid={`pinned-appointment-${a.id}`}
                >
                  <div className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300">
                    <CalendarIcon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground flex items-center gap-2 flex-wrap">
                      Upcoming appointment
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-background/70 text-muted-foreground border">
                        Pinned
                      </span>
                    </p>
                    <p className="text-xs text-foreground mt-0.5">
                      {new Date(a.date).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </p>
                    {a.notes && (
                      <p className="text-xs text-muted-foreground mt-1 truncate">{a.notes}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      updateApptMut.mutate(
                        { id: a.id, data: { completed: true } },
                        {
                          onSuccess: () => {
                            qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
                            toast({ title: "Marked complete" });
                          },
                          onError: () => toast({ title: "Couldn't mark complete", variant: "destructive" }),
                        }
                      );
                    }}
                    disabled={updateApptMut.isPending}
                    className="shrink-0 inline-flex items-center gap-1 rounded-full border border-amber-400 dark:border-amber-700 bg-white dark:bg-amber-900/40 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors disabled:opacity-60"
                    data-testid={`mark-appointment-complete-${a.id}`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Done
                  </button>
                </div>
              ))}
            </div>
          );
        })()}
        {/* Pinned outcome — most recent status_change, always rendered at
            the very top of the feed regardless of its timestamp. */}
        {pinnedOutcome && (() => {
          const raw = (pinnedOutcome.content ?? "").toLowerCase();
          const meta = (raw === "sold" || raw === "in_progress" || raw === "dead")
            ? STATUS_META[raw as LeadStatus]
            : null;
          const Icon = meta?.icon ?? Tag;
          const labelText = meta ? `Marked as ${meta.label}` : "Status cleared";
          const dotColor = meta?.feedDot ?? "text-muted-foreground";
          const bg =
            raw === "sold" ? "bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-900" :
            raw === "dead" ? "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900" :
            raw === "in_progress" ? "bg-yellow-50 dark:bg-yellow-950/30 border-yellow-200 dark:border-yellow-900" :
            "bg-muted/40 border-border";
          return (
            <div
              className={`flex items-start gap-3 rounded-lg border p-3 mb-2 ${bg}`}
              data-testid="pinned-outcome"
            >
              <div className={`mt-0.5 shrink-0 ${dotColor}`}>
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground flex items-center gap-2">
                  {labelText}
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-background/70 text-muted-foreground border">
                    Pinned · Outcome
                  </span>
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {pinnedOutcome.userName && <>by {pinnedOutcome.userName} · </>}
                  {new Date(pinnedOutcome.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
              <StatusActivityActions
                activityId={pinnedOutcome.id}
                current={raw === "sold" || raw === "in_progress" || raw === "dead" ? raw : null}
                onEdit={(status) => editStatusActivity.mutate({ activityId: pinnedOutcome.id, status })}
                onDelete={() => deleteStatusActivity.mutate(pinnedOutcome.id)}
              />
            </div>
          );
        })()}

        {feed.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">
            {pinnedOutcome
              ? "No notes, calls, or texts yet."
              : "Nothing here yet. Add the first note above, or call/text the lead."}
          </p>
        ) : (
          // Cap visible feed at ~4 most-recent entries; anything beyond
          // scrolls inside its own bordered box so the lifecycle controls
          // and lead info below stay reachable without a long scroll.
          <div
            className={
              feed.length > 4
                ? "space-y-2 max-h-[320px] overflow-y-auto pr-1"
                : "space-y-2"
            }
            data-testid="activity-feed"
          >
            {feed.map((item) => {
              if (item.kind === "note") {
                const n = item.data;
                const display = n.authorName || n.authorEmail || "Unknown";
                const initial = (display[0] ?? "?").toUpperCase();
                return (
                  <div key={`note-${n.id}`} className="bg-muted/40 rounded-lg p-3 flex gap-3">
                    <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                      {initial}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-xs font-medium text-foreground truncate flex items-center gap-1.5">
                          <StickyNote className="w-3 h-3 text-muted-foreground" />
                          {display}
                          <span className="text-muted-foreground font-normal">added a note</span>
                        </p>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <p className="text-xs text-muted-foreground">
                            {new Date(n.createdAt).toLocaleString([], {
                              month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                            })}
                          </p>
                          {/* Edit/delete are only offered to the original author. */}
                          {profile?.id === n.authorUserId && editingNoteId !== n.id && (
                            <>
                              <button
                                onClick={() => {
                                  setEditingNoteId(n.id);
                                  setEditingNoteDraft(n.content);
                                }}
                                className="text-muted-foreground hover:text-primary transition-colors"
                                aria-label="Edit note"
                                data-testid={`button-edit-note-${n.id}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  deleteNote.mutate(n.id);
                                }}
                                className="text-muted-foreground hover:text-destructive transition-colors"
                                aria-label="Delete note"
                                data-testid={`button-delete-note-${n.id}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {editingNoteId === n.id ? (
                        <div className="space-y-2">
                          <Textarea
                            rows={3}
                            value={editingNoteDraft}
                            onChange={(e) => setEditingNoteDraft(e.target.value)}
                            className="text-sm"
                            data-testid={`input-edit-note-${n.id}`}
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingNoteId(null);
                                setEditingNoteDraft("");
                              }}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => {
                                const next = editingNoteDraft.trim();
                                if (!next || next === n.content) {
                                  setEditingNoteId(null);
                                  setEditingNoteDraft("");
                                  return;
                                }
                                editNote.mutate({ noteId: n.id, content: next });
                              }}
                              disabled={editNote.isPending || !editingNoteDraft.trim()}
                              data-testid={`button-save-note-${n.id}`}
                            >
                              {editNote.isPending ? "Saving…" : "Save"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-foreground whitespace-pre-wrap break-words">
                          {n.content}
                        </p>
                      )}
                      {n.mentions && n.mentions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {n.mentions.map((m) => (
                            <span
                              key={m.userId}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full"
                            >
                              <AtSign className="w-2.5 h-2.5" />
                              {m.displayName}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              if (item.kind === "legacyNote") {
                return (
                  <div key="legacy-note" className="bg-transparent rounded-lg p-3 flex gap-3">
                    <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground flex-shrink-0">
                      <StickyNote className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                          Imported note
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            legacy
                          </span>
                        </p>
                      </div>
                      <p className="text-sm text-foreground whitespace-pre-wrap break-words">
                        {item.content}
                      </p>
                    </div>
                  </div>
                );
              }

              const entry = item.data;

              // Status-change rows render as their own colored row so the
              // history clearly shows when the agent flipped Sold/Dead/etc.
              // Pipeline stage flips ("Moved to Appt Set"). Neutral
              // styling — stages aren't color-coded the way outcomes are.
              if (entry.type === "stage_change") {
                const newStage = entry.content ?? "";
                const isKnownStage = (STAGES as readonly string[]).includes(newStage);
                const labelText = newStage
                  ? `Moved to ${stageLabel(newStage)}`
                  : "Stage cleared";
                return (
                  <div key={`act-${entry.id}`} className="flex items-start gap-3 rounded-lg p-3 bg-muted/40">
                    <div className="mt-0.5 shrink-0 text-muted-foreground">
                      <Tag className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        {labelText}
                        {entry.userName && (
                          <span className="text-muted-foreground font-normal"> by {entry.userName}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {new Date(entry.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                    <StageActivityActions
                      activityId={entry.id}
                      current={isKnownStage ? newStage : null}
                      onEdit={(stage) => editStageActivity.mutate({ activityId: entry.id, stage })}
                      onDelete={() => deleteStatusActivity.mutate(entry.id)}
                    />
                  </div>
                );
              }

              // Appointment scheduled — amber row matching the "Appt Set"
              // pipeline stage badge so the booking jumps off the page.
              if (entry.type === "appointment_set") {
                return (
                  <div
                    key={`act-${entry.id}`}
                    className="flex items-start gap-3 rounded-lg p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900"
                    data-testid={`activity-appointment-set-${entry.id}`}
                  >
                    <div className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300">
                      <CalendarIcon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        Appointment set
                        {entry.content ? (
                          <span className="text-muted-foreground font-normal"> for {entry.content}</span>
                        ) : null}
                        {entry.userName && (
                          <span className="text-muted-foreground font-normal"> by {entry.userName}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {new Date(entry.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                  </div>
                );
              }

              // Carrier-side underwriting label changes.
              if (entry.type === "policy_status_change") {
                const raw = (entry.content ?? "").toLowerCase();
                const meta = (raw in POLICY_META) ? POLICY_META[raw as PolicyStatus] : null;
                const labelText = meta ? `Policy marked ${meta.label}` : "Policy status cleared";
                const currentForEdit = (raw in POLICY_META) ? (raw as PolicyStatus) : null;
                return (
                  <div key={`act-${entry.id}`} className={`flex items-start gap-3 rounded-lg p-3 ${meta?.feedBg ?? "bg-muted/40"}`}>
                    <div className={`mt-0.5 shrink-0 ${meta?.feedDot ?? "text-muted-foreground"}`}>
                      <Tag className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        {labelText}
                        {entry.userName && (
                          <span className="text-muted-foreground font-normal"> by {entry.userName}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {new Date(entry.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                    <PolicyStatusActivityActions
                      activityId={entry.id}
                      current={currentForEdit}
                      onEdit={(policyStatus) =>
                        editPolicyStatusActivity.mutate({ activityId: entry.id, policyStatus })
                      }
                      onDelete={() => deleteStatusActivity.mutate(entry.id)}
                    />
                  </div>
                );
              }

              if (entry.type === "status_change") {
                const raw = (entry.content ?? "").toLowerCase();
                const meta = (raw === "sold" || raw === "in_progress" || raw === "dead")
                  ? STATUS_META[raw as LeadStatus]
                  : null;
                const Icon = meta?.icon ?? Tag;
                const labelText = meta
                  ? `Marked as ${meta.label}`
                  : "Status cleared";
                const dotColor = meta?.feedDot ?? "text-muted-foreground";
                const bg =
                  raw === "sold" ? "bg-green-50 dark:bg-green-950/30" :
                  raw === "dead" ? "bg-red-50 dark:bg-red-950/30" :
                  raw === "in_progress" ? "bg-yellow-50 dark:bg-yellow-950/30" :
                  "bg-muted/40";
                return (
                  <div key={`act-${entry.id}`} className={`flex items-start gap-3 rounded-lg p-3 ${bg}`}>
                    <div className={`mt-0.5 shrink-0 ${dotColor}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        {labelText}
                        {entry.userName && (
                          <span className="text-muted-foreground font-normal"> by {entry.userName}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {new Date(entry.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                    <StatusActivityActions
                      activityId={entry.id}
                      current={raw === "sold" || raw === "in_progress" || raw === "dead" ? raw : null}
                      onEdit={(status) => editStatusActivity.mutate({ activityId: entry.id, status })}
                      onDelete={() => deleteStatusActivity.mutate(entry.id)}
                    />
                  </div>
                );
              }

              const isInbound = entry.type === "call_in" || entry.type === "sms_in";
              const isCall = entry.type === "call_out" || entry.type === "call_in";
              const isSms = entry.type === "sms_in" || entry.type === "sms_out";

              // iMessage-style chat bubble for SMS entries.
              if (isSms && entry.content) {
                const isOut = entry.type === "sms_out";
                const timeStr = new Date(entry.createdAt).toLocaleString([], {
                  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                });
                return (
                  <div key={`act-${entry.id}`} className={`flex flex-col ${isOut ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[78%] px-3.5 py-2 rounded-2xl text-sm whitespace-pre-wrap break-words shadow-sm ${
                        isOut
                          ? "bg-[#007AFF] text-white rounded-br-md"
                          : "bg-[#E9E9EB] text-black rounded-bl-md"
                      }`}
                    >
                      {entry.content}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1 px-1">
                      {isOut ? "Sent" : "Received"}
                      {entry.userName && isOut && <span> by {entry.userName}</span>}
                      {" · "}{timeStr}
                      {!entry.success && <span className="text-destructive ml-1">(failed)</span>}
                    </p>
                  </div>
                );
              }

              const label =
                entry.type === "call_out" ? "Call initiated" :
                entry.type === "call_in" ? "Called back!" :
                entry.type === "sms_out" ? "SMS sent" : "Replied via SMS";
              const Icon =
                entry.type === "call_in" ? PhoneIncoming :
                entry.type === "call_out" ? PhoneOutgoing :
                isInbound ? MessageCircle : MessageSquare;
              const iconColor = isInbound ? "text-green-600" : isCall ? "text-blue-600" : "text-accent-foreground";
              const bgColor = isInbound ? "bg-green-50 dark:bg-green-950/30" : isCall ? "bg-blue-50 dark:bg-blue-950/30" : "bg-muted/40";
              return (
                <div key={`act-${entry.id}`} className={`relative flex items-start gap-3 rounded-lg p-3 ${bgColor}`}>
                  <div className={`mt-0.5 shrink-0 ${iconColor}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0 pr-6">
                    <p className={`text-sm font-medium ${isInbound ? "text-green-700" : "text-foreground"}`}>
                      {label}
                      {entry.userName && !isInbound && (
                        <span className="text-muted-foreground font-normal"> by {entry.userName}</span>
                      )}
                      {!entry.success && <span className="text-destructive ml-1">(failed)</span>}
                    </p>
                    {entry.content && (
                      <p className="text-xs text-muted-foreground truncate mt-0.5">"{entry.content}"</p>
                    )}
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {new Date(entry.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </p>
                    {entry.type === "call_out" && id && (
                      <CallOutcomePicker leadId={id} activityId={entry.id} current={entry.outcome} />
                    )}
                  </div>
                  {isCall && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm("Delete this call entry?")) {
                          deleteStatusActivity.mutate(entry.id);
                        }
                      }}
                      disabled={deleteStatusActivity.isPending}
                      className="absolute top-2 right-2 inline-flex items-center justify-center w-6 h-6 rounded-full text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
                      title="Delete call entry"
                      data-testid={`button-delete-call-${entry.id}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </div>
        </div>

        {/* Lifecycle controls — Pipeline Stage drives everything. The
            standalone "Outcome" toggles were removed because they
            duplicated the stage (Closed Won = Sold, Not Interested =
            Dead). Picking "Closed Won" from the stage dropdown still
            routes through the sale dialog so premium is captured.
            Policy Status only appears once the lead is actually sold —
            it's irrelevant before then. */}
        {currentStatus === "sold" && (
        <div className="rounded-lg border bg-muted/20 p-3 mt-3 space-y-3" data-testid="lifecycle-controls">
          {/* Policy Status — carrier-side underwriting label. Only shown
              once the lead is actually sold; otherwise it's noise. Tap
              the active pill to clear. Logged as a
              policy_status_change row. */}
          {true && (
          <div>
            <Label className="text-xs text-muted-foreground uppercase tracking-wide mb-1.5 block">Policy Status</Label>
            {(() => {
              const cur = ((lead as unknown as { policyStatus?: PolicyStatus | null }).policyStatus ?? null) as PolicyStatus | null;
              const setPolicy = (next: PolicyStatus) => {
                const value = cur === next ? null : next;
                updateMut.mutate(
                  { id: id!, data: { policyStatus: value } as any },
                  {
                    onSuccess: () => {
                      invalidate();
                      qc.invalidateQueries({ queryKey: ["lead-activity", id] });
                      toast({
                        title: value
                          ? `Policy: ${POLICY_META[value].label}`
                          : "Policy status cleared",
                      });
                    },
                    onError: () => toast({ title: "Failed to update policy status", variant: "destructive" }),
                  },
                );
              };
              return (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(Object.keys(POLICY_META) as PolicyStatus[]).map((s) => {
                    const meta = POLICY_META[s];
                    const active = cur === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setPolicy(s)}
                        disabled={updateMut.isPending}
                        aria-pressed={active}
                        data-testid={`policy-status-${s}`}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${active ? meta.on : meta.off}`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
            <p className="mt-1.5 text-[11px] text-muted-foreground/80">
              Where the application sits with the carrier. Tap the active label again to clear.
            </p>
          </div>
          )}
        </div>
        )}
        </div>
      </div>

      {/* Follow-up reminders used to live in their own slab here. They
          have been condensed into the calendar icon inside the note
          composer above, with any upcoming reminders shown as a small
          list right under that composer. */}

      {/* Lead info — edit-mode only. The read-only view of these fields
          now lives directly in the lead profile header (Address, Email,
          Mortgage Company, Loan Amount, Added), so we only render this
          panel when the agent is actively editing. */}
      {draft && (
        <div className="px-5 py-4 space-y-3">
          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Lead Info</h3>
          <div className="space-y-3">
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Email</Label>
              <Input
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                placeholder="lead@example.com"
                data-testid="input-lead-email"
              />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Address</Label>
              <Input
                value={draft.address}
                onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                placeholder="123 Main St, City, State"
              />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Mortgage Company</Label>
              <Input
                value={draft.mortgageCompany}
                onChange={(e) => setDraft({ ...draft, mortgageCompany: e.target.value })}
                placeholder="Lender name"
              />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Loan Amount</Label>
              <Input
                value={draft.loanAmount}
                onChange={(e) => setDraft({ ...draft, loanAmount: e.target.value })}
                placeholder="$250,000"
              />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Added</p>
              <p className="text-sm text-foreground">{new Date(lead.createdAt).toLocaleDateString()}</p>
            </div>
          </div>
        </div>
      )}

      </div>{/* end unified lead card */}

      {/* Insurance / Customer / Policy / Health */}
      <InsurancePolicyEditor lead={lead as unknown as Record<string, unknown>} />

      {/* Past coached calls */}
      <CallSessionsList leadId={id!} onView={setViewingSessionId} />

      <EmailComposeDialog
        open={emailComposeOpen}
        onOpenChange={setEmailComposeOpen}
        to={(lead as { email?: string | null }).email ?? ""}
        subject={lead.name}
      />

      {callPickerOpen && (
        <CallScriptPicker
          open={callPickerOpen}
          onOpenChange={setCallPickerOpen}
          leadId={id!}
          leadPhone={lead.phone}
          leadName={lead.name}
          onCallStarted={({ sessionId, activityId }) => {
            setActiveSessionId(sessionId);
            setActiveCallActivityId(activityId);
          }}
        />
      )}
      {activeSessionId && (
        <LiveCallCoach
          sessionId={activeSessionId}
          leadName={lead.name}
          onClose={() => setActiveSessionId(null)}
          onEnded={() => {
            // Close the coach modal and pop the wrap-up prompt so the
            // agent can tag the outcome + jot a note while it's fresh.
            // We snapshot the activityId now so a follow-up call
            // doesn't overwrite the pending prompt's target.
            const activityId = activeCallActivityId;
            setActiveSessionId(null);
            setActiveCallActivityId(null);
            setPostCallPrompt({ activityId, openedAt: Date.now() });
          }}
        />
      )}
      {postCallPrompt && id && (
        <PostCallPrompt
          leadId={id}
          activityId={postCallPrompt.activityId}
          onClose={() => setPostCallPrompt(null)}
        />
      )}
      {viewingSessionId && viewingSessionId !== activeSessionId && (
        <LiveCallCoach
          sessionId={viewingSessionId}
          leadName={lead.name}
          onClose={() => setViewingSessionId(null)}
        />
      )}

      {/* SMS dialog */}
      <Dialog open={smsOpen} onOpenChange={setSmsOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Send SMS to {lead.name}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">To: {lead.phone}</p>
          <Textarea
            rows={4}
            value={smsMsg}
            onChange={e => setSmsMsg(e.target.value)}
            placeholder="Type your message..."
          />
          {/* Per-message channel toggle. Defaults to your saved preference but
              can be overridden for this one send. SendBlue auto-falls back to
              Twilio if the recipient isn't on iMessage. */}
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs">
            <button
              type="button"
              onClick={() => setSmsChannel("sendblue")}
              className={`flex-1 px-2.5 py-1.5 rounded-md transition-colors ${smsChannel === "sendblue" ? "bg-[#007AFF] text-white shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              iMessage (blue)
            </button>
            <button
              type="button"
              onClick={() => setSmsChannel("twilio")}
              className={`flex-1 px-2.5 py-1.5 rounded-md transition-colors ${smsChannel === "twilio" ? "bg-[#65C466] text-white shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              SMS (green)
            </button>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSmsOpen(false)}>Cancel</Button>
            <Button onClick={doSms} disabled={smsMut.isPending || !smsMsg.trim()}>
              {smsMut.isPending ? "Sending..." : "Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Appointment dialog — uses a full inline calendar (matches the
          follow-up reminder picker) so the agent can see the whole month
          at once instead of opening a tiny date popover. */}
      <Dialog open={apptOpen} onOpenChange={setApptOpen}>
        {/* Custom no-overlay portal so the lead profile stays visible
            behind the scheduler. Narrower max width + tighter padding
            so the dialog doesn't dominate the screen. */}
        <DialogPrimitive.Portal>
          <DialogPrimitive.Content
            className={cn(
              "fixed left-[50%] top-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] sm:max-w-md translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-4 shadow-lg duration-200 sm:rounded-lg",
              "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
            )}
          >
            <DialogPrimitive.Close className="absolute right-3 top-3 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
            <DialogPrimitive.Title className="text-sm font-semibold">
              Schedule Appointment
            </DialogPrimitive.Title>
          <div className="space-y-2">
            {/* Once a day is picked but no time yet, fade and lock the
                calendar so the agent visually understands they're now
                on the time step. Lifts the moment a time is chosen. */}
            <div
              className={`rounded-md border border-border w-full transition-opacity [&_table]:w-full [&_.rdp]:w-full [&_.rdp-month]:w-full [&_.rdp-table]:w-full [&_.rdp-cell]:p-0 [&_.rdp-day]:w-full [&_.rdp-day]:h-9 ${
                apptDateOnly && !apptTimeOnly ? "opacity-40 pointer-events-none" : ""
              }`}
              aria-disabled={apptDateOnly && !apptTimeOnly ? true : undefined}
            >
              <Calendar
                mode="single"
                selected={apptDateOnly ? new Date(`${apptDateOnly}T00:00:00`) : undefined}
                onSelect={(d) => {
                  // Picking a new day always clears any prior time so
                  // a stale time can't silently ride along.
                  setApptTimeOnly("");
                  if (!d) { setApptDateOnly(""); return; }
                  const pad = (n: number) => String(n).padStart(2, "0");
                  setApptDateOnly(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
                }}
                initialFocus
                className="w-full p-2"
              />
            </div>
            <div
              ref={apptTimeWrapRef}
              className={`flex items-center gap-2 rounded-md p-2 -mx-2 transition-colors ${
                apptDateOnly && !apptTimeOnly ? "bg-primary/5 ring-1 ring-primary/40" : ""
              }`}
            >
              <Label className="text-xs text-muted-foreground flex-shrink-0">
                Time <span className="text-destructive">*</span>
              </Label>
              <div className="flex-1">
                <TimePicker
                  value={apptTimeOnly}
                  onChange={setApptTimeOnly}
                  data-testid="input-appt-time"
                />
              </div>
            </div>
            {apptDateOnly && !apptTimeOnly && (
              <p className="text-[11px] text-muted-foreground -mt-1">
                Now pick a time to continue
              </p>
            )}
            <p className="text-[11px] text-muted-foreground/80 -mt-1">
              Saved appointments are automatically pushed to your connected Google Calendar.
            </p>
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Your Phone (for reminders) *</Label>
              <Input placeholder="+1 555 000 0000" value={agentPhone} onChange={e => setAgentPhone(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Add a note</Label>
              <Textarea
                rows={3}
                value={apptNotes}
                onChange={e => setApptNotes(e.target.value)}
                placeholder="Meeting notes..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setApptOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={scheduleAppt} disabled={apptMut.isPending || !apptDate || !agentPhone}>
              {apptMut.isPending ? "Scheduling..." : "Schedule"}
            </Button>
          </DialogFooter>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </Dialog>

      {/* Mark Sold / Cancelled — captures annual premium so the dashboard
          totals roll up correctly. Same dialog handles both statuses; the
          color + copy adapts to whichever button the agent tapped. */}
      <Dialog open={saleOpen} onOpenChange={setSaleOpen}>
        <DialogContent data-testid="sale-dialog">
          <DialogHeader>
            <DialogTitle>
              {saleStatus === "sold" ? "Mark policy sold" : "Mark policy cancelled"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Enter the premium for the policy you just {saleStatus === "sold" ? "sold" : "cancelled"}.
              This rolls up on your dashboard and your commission cut.
            </p>
            <div className="grid grid-cols-[1fr_140px] gap-2 items-end">
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">
                  {premiumType === "monthly" ? "Monthly" : "Annual"} Premium (USD) *
                </Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">$</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    className="pl-7"
                    placeholder={premiumType === "monthly" ? "100" : "1200"}
                    value={salePremium}
                    onChange={(e) => setSalePremium(e.target.value)}
                    data-testid="sale-premium-input"
                    autoFocus
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">Type</Label>
                <Select value={premiumType} onValueChange={(v) => setPremiumType(v as "monthly" | "annual")}>
                  <SelectTrigger data-testid="sale-premium-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="annual">Annual</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {(() => {
              const n = Number(salePremium);
              if (!Number.isFinite(n) || n <= 0) return null;
              const annual = premiumType === "monthly" ? n * 12 : n;
              const monthly = premiumType === "monthly" ? n : n / 12;
              const fmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
              return (
                <p className="text-xs text-muted-foreground" data-testid="sale-premium-preview">
                  {premiumType === "monthly" ? (
                    <>Annual premium: <span className="font-semibold text-foreground">{fmt.format(annual)}</span></>
                  ) : (
                    <>Monthly equivalent: <span className="font-semibold text-foreground">{fmt.format(monthly)}</span></>
                  )}
                </p>
              );
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaleOpen(false)} disabled={markSaleMut.isPending}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                const n = Number(salePremium);
                if (!Number.isFinite(n) || n < 0) {
                  toast({ title: "Enter a valid premium amount", variant: "destructive" });
                  return;
                }
                const annual = premiumType === "monthly" ? n * 12 : n;
                markSaleMut.mutate(
                  { id: id!, data: { status: saleStatus, annualPremium: annual } },
                  {
                    onSuccess: () => {
                      // Pair the outcome with the matching pipeline stage so
                      // the kanban board and the lead detail tell the same story.
                      if (lead.stage !== "Closed Won") {
                        updateMut.mutate(
                          { id: id!, data: { stage: "Closed Won" as any } },
                          { onSuccess: invalidate },
                        );
                      } else {
                        invalidate();
                      }
                      qc.invalidateQueries({ queryKey: ["lead-activity", id] });
                      qc.invalidateQueries({ queryKey: ["/api/dashboard/sales"] });
                      setSaleOpen(false);
                      toast({
                        title: saleStatus === "sold" ? "Marked as Delivered" : "Marked as Cancelled",
                      });
                    },
                    onError: () => toast({ title: "Failed to update", variant: "destructive" }),
                  },
                );
              }}
              disabled={markSaleMut.isPending || salePremium === ""}
              data-testid="sale-confirm"
            >
              {markSaleMut.isPending ? "Saving..." : saleStatus === "sold" ? "Mark Delivered" : "Mark Cancelled"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Script reader — opens any chosen script in a roomy modal so the
          agent can read it comfortably mid-call without squinting at a
          row in the side panel. Whitespace is preserved so paragraph
          breaks in the original script display correctly. */}
      <Dialog
        open={!!viewingScript}
        onOpenChange={(o) => {
          if (!o) {
            setViewingScript(null);
            setShowRawScript(false);
          }
        }}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pr-8">
              <FileText className="w-5 h-5 text-muted-foreground flex-shrink-0" />
              <span className="truncate">{viewingScript?.name}</span>
            </DialogTitle>
          </DialogHeader>
          {(() => {
            // Auto-fill merge tags ({name}, {coverage_amount}, etc.)
            // with this lead's data so the agent can read the script
            // verbatim. Falls back gracefully when fields are blank —
            // unfilled tokens are left in place so it's obvious which
            // info we're missing.
            const raw = viewingScript?.content ?? "";
            const map = lead ? buildScriptMergeMap(lead, profile) : {};
            const { merged, replaced, missing } = applyScriptMerge(raw, map);
            const display = showRawScript ? raw : merged;
            const canMerge = replaced > 0 || missing.length > 0;
            return (
              <>
                {canMerge && (
                  <div className="flex items-center justify-between gap-3 -mt-1 mb-1 px-3 py-2 rounded-md bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/50 text-xs">
                    <div className="flex items-center gap-2 flex-wrap text-indigo-900 dark:text-indigo-200">
                      <Sparkles className="w-3.5 h-3.5 flex-shrink-0" />
                      {showRawScript ? (
                        <span>Showing original script with placeholders.</span>
                      ) : (
                        <span>
                          Auto-filled with <span className="font-semibold">{lead?.name}</span>'s info
                          {replaced > 0 && <> ({replaced} field{replaced === 1 ? "" : "s"})</>}
                          {missing.length > 0 && (
                            <span className="text-amber-700 dark:text-amber-300 ml-1">
                              · {missing.length} missing: {missing.slice(0, 4).join(", ")}{missing.length > 4 ? "…" : ""}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRawScript((v) => !v)}
                      className="flex-shrink-0 text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 hover:underline"
                      data-testid="script-toggle-raw"
                    >
                      {showRawScript ? "Show filled" : "Show raw"}
                    </button>
                  </div>
                )}
                <div className="overflow-y-auto flex-1 -mx-6 px-6">
                  <pre className="whitespace-pre-wrap font-sans text-base leading-relaxed text-foreground">
                    {display || "(This script has no content yet.)"}
                  </pre>
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (display) {
                        void navigator.clipboard.writeText(display);
                        toast({
                          title: showRawScript
                            ? "Script copied to clipboard"
                            : "Script copied with lead's info filled in",
                        });
                      }
                    }}
                  >
                    Copy
                  </Button>
                  <Button onClick={() => { setViewingScript(null); setShowRawScript(false); }}>Close</Button>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div></div>
  );
}

/**
 * Inline pill row that lets the agent tag the outcome of an outbound
 * call right from the activity timeline. Drives the daily phone-call
 * analytics on the home dashboard. Tapping the active pill clears the
 * outcome (toggle behavior). Invalidates both the lead-activity query
 * and the home dashboard so numbers update immediately.
 */

/**
 * Pops automatically when a call ends. Lets the agent tag the outcome
 * (drives the home dashboard's call breakdown) and jot a quick note
 * while the conversation is fresh. Both fields are optional — Skip
 * just dismisses without writing anything.
 *
 * `activityId` is the call_out row id returned by /api/call when the
 * call started. Threading it through avoids the "newest call_out for
 * this lead" race that would mis-target the outcome if a teammate
 * called the same lead in parallel. If activityId is null (call
 * activity insert failed) the outcome chips are disabled with a
 * helper note — the agent can still leave a note.
 */
function PostCallPrompt({
  leadId,
  activityId,
  onClose,
}: {
  leadId: string;
  activityId: number | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const setOutcomeMut = useSetCallOutcome();

  const save = async () => {
    setSaving(true);
    try {
      const tasks: Promise<unknown>[] = [];
      if (outcome && activityId !== null) {
        tasks.push(
          setOutcomeMut.mutateAsync({
            id: leadId,
            activityId,
            data: { outcome },
          }),
        );
      }
      const trimmed = note.trim();
      if (trimmed) {
        tasks.push(
          customFetch(`/api/leads/${leadId}/notes`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: trimmed, mentionedUserIds: [] }),
          }),
        );
      }
      await Promise.all(tasks);
      qc.invalidateQueries({ queryKey: ["lead-activity", leadId] });
      qc.invalidateQueries({ queryKey: ["lead-notes", leadId] });
      qc.invalidateQueries({ queryKey: getGetActivityDashboardQueryKey() });
      if (tasks.length > 0) {
        toast({ title: "Call wrap-up saved" });
      }
      onClose();
    } catch {
      toast({ title: "Failed to save call wrap-up", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const options: { value: CallOutcome; label: string; activeClass: string }[] = [
    { value: "contacted",       label: "Contacted",     activeClass: "bg-emerald-600 text-white border-emerald-600" },
    { value: "appointment_set", label: "Appt set",      activeClass: "bg-amber-600 text-white border-amber-600" },
    { value: "voicemail",       label: "Voicemail",     activeClass: "bg-indigo-600 text-white border-indigo-600" },
    { value: "no_answer",       label: "No answer",     activeClass: "bg-slate-600 text-white border-slate-600 dark:bg-slate-500 dark:border-slate-500" },
    { value: "wrong_number",    label: "Wrong number",  activeClass: "bg-rose-600 text-white border-rose-600" },
  ];

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md" data-testid="post-call-prompt">
        <DialogHeader>
          <DialogTitle>How did the call go?</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          <div>
            <Label className="text-xs text-muted-foreground mb-2 block">
              Outcome
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {options.map((opt) => {
                const isActive = outcome === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={saving || activityId === null}
                    onClick={() => setOutcome(isActive ? null : opt.value)}
                    data-testid={`post-call-outcome-${opt.value}`}
                    className={
                      "text-xs px-3 py-1.5 rounded-full border transition-colors " +
                      (activityId === null ? "opacity-50 cursor-not-allowed " : "") +
                      (isActive
                        ? opt.activeClass
                        : "bg-card border-border text-foreground hover:bg-muted")
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {activityId === null && (
              <p className="text-[11px] text-muted-foreground mt-2">
                Couldn't link this call to an activity row — you can still leave a note.
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="post-call-note" className="text-xs text-muted-foreground mb-2 block">
              Notes (optional)
            </Label>
            <Textarea
              id="post-call-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What did you talk about? Next steps?"
              rows={4}
              disabled={saving}
              data-testid="post-call-note"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={saving}
            data-testid="post-call-skip"
          >
            Skip
          </Button>
          <Button
            onClick={save}
            disabled={saving || (!outcome && !note.trim())}
            data-testid="post-call-save"
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CallOutcomePicker({
  leadId,
  activityId,
  current,
}: {
  leadId: string;
  activityId: number;
  current: CallOutcome | null;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const mut = useSetCallOutcome({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ["lead-activity", leadId] });
        qc.invalidateQueries({ queryKey: getGetActivityDashboardQueryKey() });
      },
      onError: () => toast({ title: "Failed to tag call", variant: "destructive" }),
    },
  });

  const options: { value: CallOutcome; label: string; activeClass: string }[] = [
    { value: "contacted",       label: "Contacted",     activeClass: "bg-emerald-600 text-white border-emerald-600" },
    { value: "appointment_set", label: "Appt set",      activeClass: "bg-amber-600 text-white border-amber-600" },
    { value: "voicemail",       label: "Voicemail",     activeClass: "bg-indigo-600 text-white border-indigo-600" },
    { value: "no_answer",       label: "No answer",     activeClass: "bg-slate-600 text-white border-slate-600 dark:bg-slate-500 dark:border-slate-500" },
    { value: "wrong_number",    label: "Wrong number",  activeClass: "bg-rose-600 text-white border-rose-600" },
  ];

  return (
    <div className="mt-2 flex flex-wrap gap-1.5" data-testid={`outcome-picker-${activityId}`}>
      {options.map((opt) => {
        const isActive = current === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={mut.isPending}
            onClick={() => {
              mut.mutate({
                id: leadId,
                activityId,
                // Tapping the active pill clears the tag (toggle).
                data: { outcome: isActive ? null : opt.value },
              });
            }}
            data-testid={`outcome-${opt.value}-${activityId}`}
            className={
              "text-[11px] px-2 py-0.5 rounded-full border transition-colors " +
              (isActive
                ? opt.activeClass
                : "bg-card border-border text-foreground hover:bg-muted")
            }
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
