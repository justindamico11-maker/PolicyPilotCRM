import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Send, ChevronRight, Search, Inbox, User, Users, Bot, Sparkles, Zap, Settings as SettingsIcon, FileText, CreditCard, ChevronDown, SquarePen, ArrowLeft } from "lucide-react";
import {
  customFetch,
  useSendSms,
  useListMessageThreads,
  useGetMessageThread,
  useGetLead,
  useGetTemplates,
  getGetTemplatesQueryKey,
  getListMessageThreadsQueryKey,
  getGetMessageThreadQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { fetchMyProfile, updateAiSettings, type UserProfile } from "@/lib/api-users";
import { buildScriptMergeMap, applyScriptMerge } from "@/lib/script-merge";

type Tab = "inbox" | "ai";

export default function MessagesPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("inbox");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // New-message composer (text any phone number, no lead required).
  const [composeOpen, setComposeOpen] = useState(false);
  // "team" = my leads + teammates' leads (default). "mine" = just my leads.
  const [scope, setScope] = useState<"mine" | "team">("team");

  const { data: threads = [], isLoading: threadsLoading } = useListMessageThreads(
    { scope },
    {
      query: {
        queryKey: getListMessageThreadsQueryKey({ scope }),
        refetchInterval: 30_000,
      },
    },
  );

  // On mobile, tapping "Back" must land on the inbox list — so we
  // suppress the auto-select below after an explicit back action.
  // Any manual thread selection re-enables it.
  const suppressAutoSelect = useRef(false);
  // Auto-select the first thread once loaded so the right pane isn't
  // empty. Desktop-only: on phones the list IS the landing view, and
  // auto-selecting would skip straight into a conversation.
  const isDesktop = () =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;
  useEffect(() => {
    if (!selectedLeadId && threads.length > 0 && !suppressAutoSelect.current && isDesktop()) {
      setSelectedLeadId(threads[0].leadId);
    }
  }, [selectedLeadId, threads]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.leadName.toLowerCase().includes(q) ||
        t.leadPhone.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q),
    );
  }, [threads, search]);

  const refresh = () => {
    // Invalidate every cached scope so the inbox shows the new message
    // regardless of which tab the user is currently viewing.
    qc.invalidateQueries({ queryKey: ["/api/messages/threads"] });
    if (selectedLeadId) {
      qc.invalidateQueries({
        queryKey: getGetMessageThreadQueryKey(selectedLeadId),
      });
    }
  };

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Inbox list */}
      <div
        className={cn(
          "flex-shrink-0 border-r bg-card flex-col",
          (selectedLeadId && tab === "inbox") || tab === "ai"
            ? "hidden md:flex w-80"
            : "flex w-full md:w-80"
        )}
      >
        <div className="px-4 pt-5 pb-3 border-b space-y-3">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-primary" />
            <h1 className="text-lg font-bold text-foreground">Messages</h1>
          </div>

          {/* Top-level Inbox / AI Assist tabs. AI Assist is where the
              auto-reply toggle and the "blast first text to new leads"
              button live so they're co-located with the conversations. */}
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab("inbox")}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors",
                tab === "inbox"
                  ? "bg-background text-foreground shadow-sm font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
              data-testid="tab-inbox"
            >
              <Inbox className="w-3.5 h-3.5" />
              Inbox
            </button>
            <button
              type="button"
              onClick={() => setTab("ai")}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors",
                tab === "ai"
                  ? "bg-background text-foreground shadow-sm font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
              data-testid="tab-ai"
            >
              <Bot className="w-3.5 h-3.5" />
              AI Assist
            </button>
          </div>

          {tab === "inbox" && (
            <>
              {/* Scope toggle: just my leads vs everything I can see across the team */}
              <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setScope("mine");
                    setSelectedLeadId(null);
                  }}
                  className={cn(
                    "flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors",
                    scope === "mine"
                      ? "bg-background text-foreground shadow-sm font-medium"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <User className="w-3.5 h-3.5" />
                  Mine
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScope("team");
                    setSelectedLeadId(null);
                  }}
                  className={cn(
                    "flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors",
                    scope === "team"
                      ? "bg-background text-foreground shadow-sm font-medium"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Users className="w-3.5 h-3.5" />
                  Team
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, phone, message…"
                    className="pl-8 h-9 text-sm"
                  />
                </div>
                {/* iPhone-style compose button — square with pencil icon. */}
                <button
                  type="button"
                  onClick={() => setComposeOpen(true)}
                  aria-label="New message"
                  title="New message"
                  data-testid="btn-new-message"
                  className="flex-shrink-0 h-9 w-9 flex items-center justify-center rounded-full bg-muted/60 text-foreground hover:bg-muted transition-colors border border-border"
                >
                  <SquarePen className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>

        {tab === "inbox" ? (
          <div className="flex-1 overflow-y-auto">
            {threadsLoading ? (
              <div className="text-center py-12 text-sm text-muted-foreground">Loading…</div>
            ) : filteredThreads.length === 0 ? (
              <div className="text-center py-16 px-6">
                <Inbox className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                <p className="text-sm text-muted-foreground">
                  {search ? "No matching conversations." : "No conversations yet."}
                </p>
                <p className="text-xs text-muted-foreground/70 mt-1">
                  Texts you send or receive will appear here.
                </p>
              </div>
            ) : (
              filteredThreads.map((t) => {
                const active = t.leadId === selectedLeadId;
                return (
                  <div
                    key={t.leadId}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      suppressAutoSelect.current = false;
                      setSelectedLeadId(t.leadId);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        suppressAutoSelect.current = false;
                        setSelectedLeadId(t.leadId);
                      }
                    }}
                    className={cn(
                      "w-full text-left px-4 py-3 border-b transition-colors cursor-pointer",
                      active ? "bg-primary/10" : "hover:bg-muted/50",
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2 mb-0.5">
                      {/* Tapping the name jumps to the lead profile;
                          tapping anywhere else on the row just selects
                          the conversation. */}
                      <Link
                        href={`/leads/${t.leadId}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-sm text-foreground truncate hover:underline hover:text-primary"
                        title="Open lead profile"
                      >
                        {t.leadName}
                      </Link>
                      <span className="text-[10px] text-muted-foreground flex-shrink-0">
                        {formatTimeShort(t.lastAt)}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      <span className="text-muted-foreground/70">
                        {t.lastDirection === "sms_in" ? "← " : "→ "}
                      </span>
                      {t.lastMessage || "(no content)"}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <Badge variant="outline" className="text-[10px] py-0 px-1.5 font-normal">
                        {t.leadStage}
                      </Badge>
                      {/* In Team view, mark teammates' threads so the agent
                          knows it's not their own conversation. */}
                      {scope === "team" && !t.isMine && (
                        <Badge
                          variant="outline"
                          className="text-[10px] py-0 px-1.5 font-normal bg-muted/60 flex items-center gap-1"
                        >
                          <Users className="w-2.5 h-2.5" />
                          Teammate
                        </Badge>
                      )}
                      <span className="text-[10px] text-muted-foreground/70">
                        {t.messageCount} msg{t.messageCount === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 py-3 text-xs text-muted-foreground">
            <p>
              Configure AI on the right. Auto-reply runs in the background;
              the blast button works through your "New Lead" stage one text
              at a time.
            </p>
          </div>
        )}
      </div>

      {/* Right pane */}
      <div
        className={cn(
          "flex-1 flex-col bg-background min-w-0",
          (selectedLeadId && tab === "inbox") || tab === "ai"
            ? "flex"
            : "hidden md:flex"
        )}
      >
        {tab === "inbox" ? (
          selectedLeadId ? (
            <ConversationPane
              leadId={selectedLeadId}
              onSent={() => {
                refresh();
                toast({ title: "Message sent" });
              }}
              onBack={() => {
                suppressAutoSelect.current = true;
                setSelectedLeadId(null);
              }}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              Select a conversation to start texting.
            </div>
          )
        ) : (
          <AiAssistPane
            onBack={() => {
              // On mobile, back from AI Assist should land on the inbox
              // list, not jump into a conversation.
              suppressAutoSelect.current = true;
              setSelectedLeadId(null);
              setTab("inbox");
            }}
          />
        )}
      </div>

      <NewMessageDialog
        open={composeOpen}
        onOpenChange={setComposeOpen}
        onSent={() => {
          refresh();
          toast({ title: "Message sent" });
        }}
      />
    </div>
  );
}

/**
 * Compose a brand-new SMS to any phone number — no lead required.
 * Hits the same /api/sms endpoint the conversation pane uses, just
 * without a leadId so it goes straight out via Twilio.
 */
function NewMessageDialog({
  open,
  onOpenChange,
  onSent,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSent: () => void;
}) {
  const { toast } = useToast();
  const smsMut = useSendSms();
  const [to, setTo] = useState("");
  const [body, setBody] = useState("");
  const [channel, setChannel] = useState<"twilio" | "sendblue">("twilio");

  // Reset the form whenever the dialog reopens so the agent always
  // starts clean (no stale draft from the previous send).
  useEffect(() => {
    if (open) {
      setTo("");
      setBody("");
    }
  }, [open]);

  const send = () => {
    const cleanTo = to.trim();
    const message = body.trim();
    if (!cleanTo || !message) return;
    smsMut.mutate(
      { data: { to: cleanTo, message, channel } },
      {
        onSuccess: () => {
          onOpenChange(false);
          onSent();
        },
        onError: (e: unknown) => {
          toast({
            title: "Failed to send",
            description: e instanceof Error ? e.message : "Try again in a moment.",
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription>
            Text any phone number directly. No lead record required — the
            text will be sent right away.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* Channel picker — same colors/labels as the conversation
              composer so the agent doesn't have to relearn it. */}
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs w-fit">
            <button
              type="button"
              onClick={() => setChannel("sendblue")}
              className={cn(
                "px-3 py-1.5 rounded-md transition-colors",
                channel === "sendblue"
                  ? "bg-[#007AFF] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              iMessage
            </button>
            <button
              type="button"
              onClick={() => setChannel("twilio")}
              className={cn(
                "px-3 py-1.5 rounded-md transition-colors",
                channel === "twilio"
                  ? "bg-[#65C466] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              SMS (green)
            </button>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              To
            </label>
            <Input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="(555) 123-4567"
              type="tel"
              autoFocus
              data-testid="input-new-message-to"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Message
            </label>
            <Textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={channel === "sendblue" ? "iMessage" : "Type a Message"}
              className="text-sm resize-none"
              data-testid="input-new-message-body"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={smsMut.isPending}>
            Cancel
          </Button>
          <Button onClick={send} disabled={smsMut.isPending || !to.trim() || !body.trim()}>
            <Send className="w-4 h-4 mr-1" />
            {smsMut.isPending ? "Sending…" : "Send"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const TEMPLATE_LABEL: Record<string, string> = {
  initialOutreach: "Initial Outreach",
  followUp: "Follow Up",
  appointmentReminder: "Appt Reminder",
  appointmentConfirmation: "Appt Confirmation",
};

function ConversationPane({ leadId, onSent, onBack }: { leadId: string; onSent: () => void; onBack: () => void }) {
  const { toast } = useToast();
  const smsMut = useSendSms();
  const [draft, setDraft] = useState("");
  const [channel, setChannel] = useState<"twilio" | "sendblue">("twilio");
  const [templateOpen, setTemplateOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 60_000,
  });

  const { data: templates } = useGetTemplates({
    query: { queryKey: getGetTemplatesQueryKey(), staleTime: 60_000 },
  });

  useEffect(() => {
    if (profile?.defaultMessageChannel) setChannel(profile.defaultMessageChannel);
  }, [profile?.defaultMessageChannel]);

  const { data, isLoading } = useGetMessageThread(leadId, {
    query: {
      queryKey: getGetMessageThreadQueryKey(leadId),
      refetchInterval: 15_000,
    },
  });

  // Full lead profile so the right-side info column can show every
  // useful field (address, mortgage company, premium, dates, etc).
  // The thread endpoint only returns the four columns it needs.
  const { data: fullLead } = useGetLead(leadId);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [data?.messages.length]);

  const send = () => {
    const raw = draft.trim();
    if (!raw || !data) return;
    // Auto-fill any merge tags ({{firstName}}, {{company}}, etc.) right
    // before sending — covers the case where the agent typed or pasted
    // a template directly without using the Templates picker.
    const mergeMap = buildScriptMergeMap((fullLead ?? data.lead) as any, profile ?? null);
    const body = applyScriptMerge(raw, mergeMap).merged;
    smsMut.mutate(
      { data: { to: data.lead.phone, message: body, leadId, channel } },
      {
        onSuccess: () => {
          setDraft("");
          onSent();
        },
        onError: (e: unknown) => {
          toast({
            title: "Failed to send",
            description: e instanceof Error ? e.message : "Try again in a moment.",
            variant: "destructive",
          });
        },
      },
    );
  };

  const applyTemplate = (key: string, text: string) => {
    const lead = data?.lead ?? {};
    const mergeMap = buildScriptMergeMap(lead as any, profile ?? null);
    const { merged } = applyScriptMerge(text, mergeMap);
    setDraft(merged);
    setTemplateOpen(false);
    toast({ title: `"${TEMPLATE_LABEL[key] ?? key}" loaded` });
  };

  const mmsMut = useMutation({
    mutationFn: ({ mediaUrl, body }: { mediaUrl: string; body: string }) =>
      customFetch<{ success: boolean }>("/api/sms/mms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: data?.lead.phone, body, mediaUrl, leadId }),
      }),
    onSuccess: (_, vars) => {
      onSent();
      toast({ title: vars.body.includes("business card") ? "Business card sent" : "License image sent" });
    },
    onError: (e: unknown) =>
      toast({
        title: "Failed to send attachment",
        description: e instanceof Error ? e.message : "Try again.",
        variant: "destructive",
      }),
  });

  const sendAttachment = (objectPath: string, label: string) => {
    if (!data?.lead.phone) return;
    const mediaUrl = `${window.location.origin}/api/storage${objectPath}`;
    mmsMut.mutate({ mediaUrl, body: label });
  };

  const hasBusinessCard = Boolean(profile?.businessCardUrl);
  const hasLicense = Boolean(profile?.insuranceLicenseUrl);
  const hasAttachments = hasBusinessCard || hasLicense;

  const aiMut = useMutation({
    mutationFn: () =>
      customFetch<{ message: string; mode: "reply" | "first_touch" }>(
        "/api/ai/drafts/suggest",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leadId }),
        },
      ),
    onSuccess: (r) => {
      setDraft(r.message);
      toast({ title: r.mode === "first_touch" ? "AI first-touch drafted" : "AI reply drafted" });
    },
    onError: (e: unknown) =>
      toast({
        title: "Couldn't draft with AI",
        description: e instanceof Error ? e.message : "Try again.",
        variant: "destructive",
      }),
  });

  return (
    <>
      {/* Header — name itself is the link to the lead profile (no
          separate "Open lead" button; the whole name is clickable).
          Profile info sits directly below the name as a horizontal
          strip so the agent can see all the context at a glance. */}
      <div className="px-6 py-3 border-b bg-card">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="md:hidden -ml-2 mr-1 flex-shrink-0" onClick={onBack}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          {data ? (
            <Link
              href={`/leads/${data.lead.id}`}
              className="text-2xl font-extrabold text-foreground truncate hover:underline underline-offset-4 decoration-2 decoration-violet-500/60"
              title="Open lead profile"
              data-testid="conv-lead-name-link"
            >
              {data.lead.name}
            </Link>
          ) : (
            <h2 className="text-2xl font-extrabold text-foreground truncate">…</h2>
          )}
        </div>
        <LeadInfoStrip leadId={leadId} fullLead={(fullLead ?? null) as Record<string, unknown> | null} fallbackLead={data?.lead ?? null} />
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-2">
        {isLoading ? (
          <div className="text-center py-12 text-sm text-muted-foreground">Loading…</div>
        ) : !data || data.messages.length === 0 ? (
          <div className="text-center py-16 text-sm text-muted-foreground">
            No messages yet. Send the first one below — or tap "Draft with AI".
          </div>
        ) : (
          data.messages.map((m) => (
            <MessageBubble
              key={m.id}
              direction={m.direction}
              content={m.content}
              createdAt={m.createdAt}
              success={m.success}
              onReplyWithAi={
                m.direction === "sms_in" && !aiMut.isPending
                  ? () => aiMut.mutate()
                  : undefined
              }
            />
          ))
        )}
      </div>

      {/* Composer */}
      <div className="border-t bg-card px-6 py-4 space-y-2">
        {/* Toolbar row */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Channel picker */}
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs w-fit">
            <button
              type="button"
              onClick={() => setChannel("sendblue")}
              className={cn(
                "px-3 py-1.5 rounded-md transition-colors",
                channel === "sendblue"
                  ? "bg-[#007AFF] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              iMessage
            </button>
            <button
              type="button"
              onClick={() => setChannel("twilio")}
              className={cn(
                "px-3 py-1.5 rounded-md transition-colors",
                channel === "twilio"
                  ? "bg-[#65C466] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              SMS (green)
            </button>
          </div>

          {/* Template picker */}
          <Popover open={templateOpen} onOpenChange={setTemplateOpen}>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="gap-1" data-tour="message-templates">
                <FileText className="w-3.5 h-3.5" />
                Templates
                <ChevronDown className="w-3 h-3 text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 p-1" sideOffset={4}>
              {templates ? (
                Object.entries(TEMPLATE_LABEL).map(([key, label]) => {
                  const text = (templates as any)[key] as string | undefined;
                  // Pre-fill merge tags using the current lead so the
                  // preview shows exactly what will be sent.
                  const previewMap = buildScriptMergeMap((data?.lead ?? {}) as any, profile ?? null);
                  const preview = text ? applyScriptMerge(text, previewMap).merged : "";
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!text}
                      onClick={() => text && applyTemplate(key, text)}
                      className="w-full text-left px-3 py-2 rounded-md text-sm hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <div className="font-medium text-foreground">{label}</div>
                      {text ? (
                        <div className="text-xs text-muted-foreground line-clamp-2 mt-0.5 whitespace-pre-wrap">{preview}</div>
                      ) : (
                        <div className="text-xs text-muted-foreground italic mt-0.5">Not set — edit in Settings</div>
                      )}
                    </button>
                  );
                })
              ) : (
                <p className="text-xs text-muted-foreground px-3 py-4 text-center">Loading templates…</p>
              )}
            </PopoverContent>
          </Popover>

          {/* AI Draft button */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => aiMut.mutate()}
            disabled={aiMut.isPending}
            className="ml-auto"
            data-testid="btn-draft-ai"
          >
            <Sparkles className="w-3.5 h-3.5 mr-1" />
            {aiMut.isPending ? "Drafting…" : "Draft with AI"}
          </Button>
        </div>

        {/* Quick-send attachments row */}
        {hasAttachments && (
          <div className="flex items-center gap-2 flex-wrap border-t pt-2" data-tour="quick-attach">
            <span className="text-xs text-muted-foreground">Send as MMS:</span>
            {hasBusinessCard && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1 transition-colors hover:bg-primary hover:text-primary-foreground hover:border-primary cursor-pointer"
                disabled={mmsMut.isPending || !data?.lead.phone}
                onClick={() => sendAttachment(profile!.businessCardUrl, "Here's my business card")}
              >
                <CreditCard className="w-3 h-3" />
                Business Card
              </Button>
            )}
            {hasLicense && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1 transition-colors hover:bg-primary hover:text-primary-foreground hover:border-primary cursor-pointer"
                disabled={mmsMut.isPending || !data?.lead.phone}
                onClick={() => sendAttachment(profile!.insuranceLicenseUrl, "Here's my insurance license")}
              >
                <FileText className="w-3 h-3" />
                Insurance License
              </Button>
            )}
            {!hasAttachments && (
              <span className="text-xs text-muted-foreground italic">Upload files in Settings to enable quick-send</span>
            )}
          </div>
        )}

        {/* Text area + Send button */}
        <div className="flex gap-2 items-end">
          <Textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Plain Enter sends; Shift+Enter inserts a newline.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={channel === "sendblue" ? "iMessage" : "Type a Message"}
            className="text-sm resize-none flex-1"
          />
          <Button onClick={send} disabled={smsMut.isPending || !draft.trim()}>
            <Send className="w-4 h-4 mr-1" />
            {smsMut.isPending ? "Sending…" : "Send"}
          </Button>
        </div>
      </div>
    </>
  );
}

/**
 * Horizontal lead info strip shown directly under the lead name at the
 * top of the conversation. Renders only the fields that are populated
 * so the strip stays compact when there isn't much on file. Each chip
 * is a small label + value pair, easy to scan left-to-right.
 */
function LeadInfoStrip({
  leadId,
  fullLead,
  fallbackLead,
}: {
  leadId: string;
  fullLead: Record<string, unknown> | null;
  fallbackLead: { id: string; name: string; phone: string; stage: string } | null;
}) {
  const lead = (fullLead ?? fallbackLead) as Record<string, unknown> | null;
  if (!lead) {
    return (
      <aside className="hidden lg:block w-72 border-l bg-muted/20 p-4 text-xs text-muted-foreground">
        Loading lead…
      </aside>
    );
  }

  const get = (k: string): string | null => {
    const v = lead[k];
    if (v == null) return null;
    const s = String(v).trim();
    return s ? s : null;
  };

  // Compute current age from DOB when available; fall back to the
  // free-text `age` column for spreadsheet imports.
  let age: number | null = null;
  const dob = get("dateOfBirth");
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
    const raw = get("age");
    const parsed = raw ? parseInt(raw.replace(/[^0-9]/g, ""), 10) : NaN;
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 130) age = parsed;
  }

  const cents = lead.annualPremiumCents as number | null | undefined;
  const premium =
    typeof cents === "number"
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
          maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
        }).format(cents / 100)
      : null;

  const fmtDate = (iso: string | null): string | null => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };

  void age;
  void dob;
  void premium;
  void leadId;

  // Only the four fields the agent needs at a glance during a text
  // thread. Everything else lives on the full lead profile (one click
  // away on the name).
  const rows: { label: string; value: string | null }[] = [
    { label: "Address", value: get("address") },
    { label: "Mortgage Company", value: get("mortgageCompany") },
    { label: "Loan Amount", value: get("loanAmount") },
    { label: "Application Date", value: fmtDate(get("applicationDate")) },
  ].filter((r) => r.value);

  if (rows.length === 0) return null;

  return (
    <dl
      className="mt-2 flex flex-wrap items-start gap-x-6 gap-y-2"
      data-testid="conv-lead-info-strip"
    >
      {rows.map((r) => (
        <div key={r.label} className="flex flex-col leading-tight">
          <dt className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            {r.label}
          </dt>
          <dd className="text-sm font-semibold text-foreground">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Right-pane view for the "AI Assist" tab.
 * - Toggle: AI auto-reply (uses existing `aiAutoReplyEnabled` user setting).
 * - Action: blast the first AI text to every "New Lead" the agent owns.
 */
function AiAssistPane({ onBack }: { onBack: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  const toggleMut = useMutation({
    mutationFn: (enabled: boolean) => updateAiSettings({ aiAutoReplyEnabled: enabled }),
    onSuccess: (next) => {
      qc.setQueryData(["me"], next);
      toast({
        title: next.aiAutoReplyEnabled ? "Auto-reply ON" : "Auto-reply OFF",
      });
    },
    onError: () => toast({ title: "Couldn't update setting", variant: "destructive" }),
  });

  const blastMut = useMutation({
    mutationFn: () =>
      customFetch<{ sent: number; failed: number; skipped: number; total: number }>(
        "/api/ai/drafts/blast-new-leads",
        { method: "POST" },
      ),
    onSuccess: (r) => {
      toast({
        title: `First-touch blast complete`,
        description:
          r.total === 0
            ? "No new leads to text."
            : `Sent ${r.sent} · skipped ${r.skipped} (already texted) · failed ${r.failed}`,
      });
      qc.invalidateQueries({ queryKey: ["/api/messages/threads"] });
    },
    onError: (e: unknown) =>
      toast({
        title: "Blast failed",
        description: e instanceof Error ? e.message : "Try again.",
        variant: "destructive",
      }),
  });

  const enabled = profile?.aiAutoReplyEnabled ?? false;

  return (
    <div className="max-w-2xl w-full mx-auto p-6 space-y-4">
      <div className="flex items-center gap-2 mb-1">
        <Button variant="ghost" size="icon" className="md:hidden -ml-2 mr-1 flex-shrink-0" onClick={onBack}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <Bot className="w-5 h-5 text-primary flex-shrink-0" />
        <h2 className="text-xl font-bold text-foreground">AI Assist</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Hands-free first contact and inbound replies for your messaging pipeline.
      </p>

      {/* Auto-reply toggle */}
      <div className="bg-card border rounded-xl p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <SettingsIcon className="w-4 h-4 text-muted-foreground" />
              <h3 className="font-semibold text-foreground">AI Auto-Reply</h3>
              <Badge
                variant="outline"
                className={cn(
                  "text-[10px]",
                  enabled
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {enabled ? "ON" : "OFF"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              When a lead replies to one of your texts, the AI sends its draft
              automatically instead of waiting in your AI Drafts inbox.
            </p>
          </div>
          <Switch
            checked={enabled}
            disabled={toggleMut.isPending || !profile}
            onCheckedChange={(v) => toggleMut.mutate(v)}
            data-testid="toggle-auto-reply"
          />
        </div>
      </div>

      {/* Blast first-touch */}
      <div className="bg-card border rounded-xl p-4">
        <div className="flex items-center gap-2 mb-1">
          <Zap className="w-4 h-4 text-amber-500" />
          <h3 className="font-semibold text-foreground">Blast First Text to New Leads</h3>
        </div>
        <p className="text-xs text-muted-foreground mb-3">
          Generates a personalized AI opener for every lead in the
          <span className="font-medium text-foreground"> "New Lead" </span>
          stage you own that hasn't been texted yet, then sends them one
          at a time (~1 per second). Texted leads automatically move to
          <span className="font-medium text-foreground"> "Contacted"</span>.
        </p>
        <Button
          onClick={() => {
            if (
              window.confirm(
                "Send an AI-drafted first text to every untouched 'New Lead' you own? This can't be undone.",
              )
            ) {
              blastMut.mutate();
            }
          }}
          disabled={blastMut.isPending}
          data-testid="btn-blast-new-leads"
        >
          <Sparkles className="w-4 h-4 mr-1.5" />
          {blastMut.isPending ? "Sending… (this can take a moment)" : "Send first AI text to all new leads"}
        </Button>
        {blastMut.isPending && (
          <p className="text-[11px] text-muted-foreground mt-2">
            Keep this tab open until it finishes — about 1 second per lead.
          </p>
        )}
      </div>
    </div>
  );
}

function MessageBubble({
  direction, content, createdAt, success, onReplyWithAi,
}: {
  direction: "sms_in" | "sms_out";
  content: string;
  createdAt: string;
  success: boolean;
  onReplyWithAi?: () => void;
}) {
  const isOut = direction === "sms_out";
  return (
    <div className={cn("flex group", isOut ? "justify-end" : "justify-start")}>
      <div className={cn("flex items-end gap-2 max-w-[75%]", isOut && "flex-row-reverse")}>
        <div
          className={cn(
            "rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap break-words",
            isOut
              ? cn("bg-primary text-primary-foreground rounded-br-sm", !success && "opacity-60")
              : "bg-muted text-foreground rounded-bl-sm",
          )}
        >
          <div>{content || <span className="opacity-60">(empty)</span>}</div>
          <div
            className={cn(
              "text-[10px] mt-1",
              isOut ? "text-primary-foreground/70 text-right" : "text-muted-foreground",
            )}
          >
            {new Date(createdAt).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
            {!success && isOut && " · failed"}
          </div>
        </div>
        {onReplyWithAi && (
          <button
            type="button"
            onClick={onReplyWithAi}
            title="Reply with AI"
            data-testid="btn-reply-ai"
            className="opacity-0 group-hover:opacity-100 transition-opacity rounded-full p-1.5 bg-card border hover:bg-muted text-muted-foreground hover:text-foreground"
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
