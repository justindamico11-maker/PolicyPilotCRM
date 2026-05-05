import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Send, ChevronRight, Search, Inbox, User, Users } from "lucide-react";
import {
  useSendSms,
  useListMessageThreads,
  useGetMessageThread,
  getListMessageThreadsQueryKey,
  getGetMessageThreadQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";

export default function MessagesPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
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

  // Auto-select the first thread once loaded so the right pane isn't empty.
  useEffect(() => {
    if (!selectedLeadId && threads.length > 0) {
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
      <div className="w-80 flex-shrink-0 border-r bg-card flex flex-col">
        <div className="px-4 pt-5 pb-3 border-b space-y-3">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-primary" />
            <h1 className="text-lg font-bold text-foreground">Messages</h1>
          </div>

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

          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, message…"
              className="pl-8 h-9 text-sm"
            />
          </div>
        </div>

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
                <button
                  key={t.leadId}
                  type="button"
                  onClick={() => setSelectedLeadId(t.leadId)}
                  className={cn(
                    "w-full text-left px-4 py-3 border-b transition-colors",
                    active ? "bg-primary/10" : "hover:bg-muted/50",
                  )}
                >
                  <div className="flex items-baseline justify-between gap-2 mb-0.5">
                    <span className="font-medium text-sm text-foreground truncate">{t.leadName}</span>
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
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Conversation pane */}
      <div className="flex-1 flex flex-col bg-background min-w-0">
        {selectedLeadId ? (
          <ConversationPane
            leadId={selectedLeadId}
            onSent={() => {
              refresh();
              toast({ title: "Message sent" });
            }}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
            Select a conversation to start texting.
          </div>
        )}
      </div>
    </div>
  );
}

function ConversationPane({ leadId, onSent }: { leadId: string; onSent: () => void }) {
  const { toast } = useToast();
  const smsMut = useSendSms();
  const [draft, setDraft] = useState("");
  const [channel, setChannel] = useState<"twilio" | "sendblue">("twilio");
  const scrollRef = useRef<HTMLDivElement>(null);

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 60_000,
  });

  // Initialize the per-message channel from the agent's saved default.
  useEffect(() => {
    if (profile?.defaultMessageChannel) setChannel(profile.defaultMessageChannel);
  }, [profile?.defaultMessageChannel]);

  const { data, isLoading } = useGetMessageThread(leadId, {
    query: {
      queryKey: getGetMessageThreadQueryKey(leadId),
      refetchInterval: 15_000,
    },
  });

  // Auto-scroll to bottom whenever messages change.
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [data?.messages.length]);

  const send = () => {
    const body = draft.trim();
    if (!body || !data) return;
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

  return (
    <>
      {/* Header */}
      <div className="px-6 py-4 border-b bg-card flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-foreground truncate">
              {data?.lead.name ?? "…"}
            </h2>
            {data && (
              <Badge variant="outline" className="text-[10px]">{data.lead.stage}</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {data?.lead.phone ?? ""}
          </p>
        </div>
        {data && (
          <Link href={`/leads/${data.lead.id}`}>
            <a className="text-xs text-primary hover:underline flex items-center gap-1 flex-shrink-0">
              Open lead <ChevronRight className="w-3.5 h-3.5" />
            </a>
          </Link>
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-2">
        {isLoading ? (
          <div className="text-center py-12 text-sm text-muted-foreground">Loading…</div>
        ) : !data || data.messages.length === 0 ? (
          <div className="text-center py-16 text-sm text-muted-foreground">
            No messages yet. Send the first one below.
          </div>
        ) : (
          data.messages.map((m) => (
            <MessageBubble
              key={m.id}
              direction={m.direction}
              content={m.content}
              createdAt={m.createdAt}
              success={m.success}
            />
          ))
        )}
      </div>

      {/* Composer */}
      <div className="border-t bg-card px-6 py-4 space-y-2">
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
            iMessage (blue)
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
        <div className="flex gap-2 items-end">
          <Textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Type a message… (⌘/Ctrl+Enter to send)"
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

function MessageBubble({
  direction, content, createdAt, success,
}: {
  direction: "sms_in" | "sms_out";
  content: string;
  createdAt: string;
  success: boolean;
}) {
  const isOut = direction === "sms_out";
  return (
    <div className={cn("flex", isOut ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[75%] rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap break-words",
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
