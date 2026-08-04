import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  ArrowLeft,
  Mail,
  RefreshCw,
  ExternalLink,
  Inbox,
  AlertCircle,
  LogOut,
  Pencil,
  Search,
  X,
} from "lucide-react";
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
import { cn } from "@/lib/utils";

type GmailStatus = { configured: boolean; connected: boolean; email: string | null };
type GmailMessage = {
  id: string;
  threadId?: string | null;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  unread: boolean;
};
type GmailMessageDetail = {
  id: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  body: string;
};

function fromName(raw: string): string {
  if (!raw) return "Unknown sender";
  const m = raw.match(/^(.*)<.*>$/);
  return (m ? m[1] : raw).replace(/^"|"$/g, "").trim() || raw;
}

function formatDate(raw: string): string {
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function Email() {
  const [openId, setOpenId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [search, setSearch] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState({ to: "", subject: "", body: "" });
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();

  // Deep-link compose: /email?to=foo@bar.com&subject=Hi%20Foo opens the
  // compose dialog with those fields prefilled (used by the email link
  // on the lead profile so we stay inside the CRM instead of bouncing
  // out to mail.google.com).
  useEffect(() => {
    const url = new URL(window.location.href);
    const to = url.searchParams.get("to");
    const subject = url.searchParams.get("subject");
    if (!to && !subject) return;
    setDraft({ to: to ?? "", subject: subject ?? "", body: "" });
    setComposeOpen(true);
    url.searchParams.delete("to");
    url.searchParams.delete("subject");
    setLocation(url.pathname + (url.search ? url.search : ""), { replace: true });
  }, [setLocation]);

  // After the OAuth round-trip Google bounces us back to /email?gmail=…
  // — surface that as a toast and clean the query string.
  useEffect(() => {
    const url = new URL(window.location.href);
    const flag = url.searchParams.get("gmail");
    if (!flag) return;
    if (flag === "connected") {
      toast({ title: "Gmail connected", description: "Loading your inbox…" });
      qc.invalidateQueries({ queryKey: ["gmail"] });
    } else if (flag === "denied") {
      toast({ title: "Connection cancelled", variant: "destructive" });
    } else {
      toast({
        title: "Gmail connection failed",
        description: "Please try again.",
        variant: "destructive",
      });
    }
    url.searchParams.delete("gmail");
    setLocation(url.pathname + (url.search ? url.search : ""), { replace: true });
  }, [qc, setLocation, toast]);

  const status = useQuery<GmailStatus>({
    queryKey: ["gmail", "status"],
    queryFn: () => customFetch<GmailStatus>("/api/gmail/status"),
    staleTime: 30_000,
  });

  const list = useInfiniteQuery<
    { messages: GmailMessage[]; nextPageToken: string | null },
    Error
  >({
    queryKey: ["gmail", "messages"],
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const qs = pageParam ? `?pageToken=${encodeURIComponent(String(pageParam))}` : "";
      return customFetch<{ messages: GmailMessage[]; nextPageToken: string | null }>(
        `/api/gmail/messages${qs}`,
      );
    },
    getNextPageParam: (last) => last.nextPageToken ?? undefined,
    enabled: status.data?.connected === true,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const detail = useQuery<GmailMessageDetail>({
    queryKey: ["gmail", "messages", openId],
    queryFn: () => customFetch<GmailMessageDetail>(`/api/gmail/messages/${openId}`),
    enabled: !!openId,
    staleTime: 5 * 60_000,
  });

  async function startConnect() {
    setConnecting(true);
    try {
      const { url } = await customFetch<{ url: string }>("/api/gmail/oauth/url", {
        method: "POST",
      });
      window.location.href = url;
    } catch (err) {
      setConnecting(false);
      toast({
        title: "Couldn't start sign-in",
        description: err instanceof Error ? err.message : "Try again",
        variant: "destructive",
      });
    }
  }

  async function disconnect() {
    try {
      await customFetch("/api/gmail/disconnect", { method: "POST" });
      qc.invalidateQueries({ queryKey: ["gmail"] });
      setOpenId(null);
      toast({ title: "Gmail disconnected" });
    } catch (err) {
      toast({
        title: "Couldn't disconnect",
        description: err instanceof Error ? err.message : "Try again",
        variant: "destructive",
      });
    }
  }

  if (status.isLoading) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        Checking Gmail connection…
      </div>
    );
  }

  if (status.data && !status.data.configured) {
    return (
      <div className="max-w-xl mx-auto p-4 sm:p-8">
        <div className="bg-card border rounded-xl p-8 text-center">
          <AlertCircle className="w-8 h-8 mx-auto text-amber-500 mb-3" />
          <h1 className="font-display text-xl text-foreground mb-2">
            Gmail sign-in isn't configured
          </h1>
          <p className="text-sm text-muted-foreground">
            Ask the admin to set <code>GOOGLE_CLIENT_ID</code> and{" "}
            <code>GOOGLE_CLIENT_SECRET</code> on the server.
          </p>
        </div>
      </div>
    );
  }

  if (!status.data?.connected) {
    return (
      <div className="max-w-xl mx-auto p-4 sm:p-8">
        <div className="bg-card border rounded-xl p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center mb-4">
            <Mail className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl text-foreground mb-2">Connect your Gmail</h1>
          <p className="text-sm text-muted-foreground mb-6">
            Sign in with your Google account so PolicyPilot can show your inbox right here.
            We only request read-only access to your email.
          </p>
          <Button onClick={startConnect} disabled={connecting}>
            {connecting ? (
              <>
                <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Redirecting…
              </>
            ) : (
              <>
                <Mail className="w-4 h-4 mr-2" /> Sign in with Google
              </>
            )}
          </Button>
        </div>
      </div>
    );
  }

  const allMessages = (list.data?.pages ?? []).flatMap((p) => p.messages);
  const q = search.trim().toLowerCase();
  const messages = q
    ? allMessages.filter(
        (m) =>
          m.subject.toLowerCase().includes(q) ||
          m.from.toLowerCase().includes(q) ||
          m.snippet.toLowerCase().includes(q),
      )
    : allMessages;
  const openMessage = openId ? detail.data : null;

  async function sendDraft() {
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
      setComposeOpen(false);
      setDraft({ to: "", subject: "", body: "" });
      // Sent items don't show up in INBOX, but refetch so the agent
      // sees any auto-replies that come back quickly.
      qc.invalidateQueries({ queryKey: ["gmail", "messages"] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Try again";
      // The most common failure is "send_scope_missing" — surfaced
      // when the user authorized us before we added gmail.send.
      const needsReauth = msg.includes("send_scope_missing") || msg.includes("403");
      toast({
        title: needsReauth ? "Reconnect Gmail to send" : "Couldn't send",
        description: needsReauth
          ? "Disconnect and sign in again to grant send permission."
          : msg,
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Gmail-style top bar: brand on the left, fat search in the
          middle, account/actions on the right. */}
      <div className="border-b border-border bg-background px-4 py-3 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex items-center justify-between w-full md:w-auto md:w-56 flex-shrink-0">
          <div className="flex items-center gap-2">
            {openId ? (
              <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => setOpenId(null)}>
                <ArrowLeft className="w-5 h-5" />
              </Button>
            ) : (
              <div className="w-9 h-9 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
                <Mail className="w-5 h-5" />
              </div>
            )}
            <span className="font-display text-xl text-foreground">Gmail</span>
          </div>
          <div className="md:hidden flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              onClick={() => list.refetch()}
              disabled={list.isFetching}
              title="Refresh"
            >
              <RefreshCw className={cn("w-4 h-4", list.isFetching && "animate-spin")} />
            </Button>
            <Button variant="ghost" size="icon" className="h-9 w-9" onClick={disconnect} title="Disconnect Gmail">
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="flex-1 max-w-2xl w-full">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mail"
              className="pl-9 pr-9 h-11 bg-muted border-transparent focus-visible:bg-background focus-visible:border-primary/40 rounded-full"
              data-testid="gmail-search"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="hidden md:flex flex-1 items-center justify-end gap-2 min-w-0">
          <span className="hidden md:inline text-xs text-muted-foreground truncate max-w-[180px]">
            {status.data.email ?? "Connected"}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            onClick={() => list.refetch()}
            disabled={list.isFetching}
            title="Refresh"
          >
            <RefreshCw className={cn("w-4 h-4", list.isFetching && "animate-spin")} />
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={disconnect} title="Disconnect Gmail">
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Compose row — sits flush under the search bar like the
          left-rail Compose button in real Gmail. */}
      {!openId && (
        <div className="px-4 pt-4 bg-background">
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#C2E7FF] hover:bg-[#A8DBFF] text-[#001D35] px-5 py-3 text-sm font-medium shadow-sm transition-colors"
            data-testid="gmail-compose"
          >
            <Pencil className="w-4 h-4" />
            Compose
          </button>
        </div>
      )}

      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent className="sm:max-w-2xl p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-3 border-b">
            <DialogTitle className="text-base font-medium">New message</DialogTitle>
          </DialogHeader>
          <div className="px-5 py-3 space-y-2">
            <div className="flex items-center gap-3 border-b pb-2">
              <Label className="text-xs text-muted-foreground w-14">From</Label>
              <span className="text-sm text-foreground truncate">
                {status.data.email ?? "(connected account)"}
              </span>
            </div>
            <div className="flex items-center gap-3 border-b pb-2">
              <Label htmlFor="compose-to" className="text-xs text-muted-foreground w-14">
                To
              </Label>
              <Input
                id="compose-to"
                value={draft.to}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                placeholder="recipient@example.com"
                className="flex-1 border-0 shadow-none focus-visible:ring-0 px-0 h-8"
                data-testid="compose-to"
              />
            </div>
            <div className="flex items-center gap-3 border-b pb-2">
              <Label htmlFor="compose-subject" className="text-xs text-muted-foreground w-14">
                Subject
              </Label>
              <Input
                id="compose-subject"
                value={draft.subject}
                onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
                className="flex-1 border-0 shadow-none focus-visible:ring-0 px-0 h-8"
                data-testid="compose-subject"
              />
            </div>
            <Textarea
              value={draft.body}
              onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
              placeholder="Write your message…"
              rows={12}
              className="border-0 shadow-none focus-visible:ring-0 px-0 resize-none min-h-[240px]"
              data-testid="compose-body"
            />
          </div>
          <DialogFooter className="px-5 py-3 border-t bg-muted/30 flex justify-between sm:justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setComposeOpen(false)}
              disabled={sending}
            >
              Discard
            </Button>
            <Button onClick={sendDraft} disabled={sending} data-testid="compose-send">
              {sending ? "Sending…" : "Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {openId ? (
        <div className="flex-1 overflow-y-auto p-6">
          {detail.isLoading ? (
            <div className="text-sm text-muted-foreground">Loading message…</div>
          ) : detail.error ? (
            <div className="text-sm text-rose-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" /> Failed to load message.
            </div>
          ) : openMessage ? (
            <div className="max-w-3xl mx-auto bg-card border rounded-xl p-4 md:p-6 break-words">
              <h2 className="font-display text-lg text-foreground mb-2">{openMessage.subject}</h2>
              <div className="text-xs text-muted-foreground mb-1">
                <span className="font-medium text-foreground">{fromName(openMessage.from)}</span>
                <span className="opacity-70"> · {openMessage.from.match(/<(.*)>/)?.[1] ?? ""}</span>
              </div>
              <div className="text-xs text-muted-foreground mb-1">
                To: <span className="text-foreground/80">{openMessage.to}</span>
              </div>
              <div className="text-xs text-muted-foreground mb-4">
                {new Date(openMessage.date).toLocaleString()}
              </div>
              <div className="border-t pt-4 text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                {openMessage.body || "(no message body)"}
              </div>
              <div className="mt-6 pt-4 border-t flex">
                <a
                  href={`https://mail.google.com/mail/u/0/#inbox/${openMessage.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-primary hover:underline flex items-center gap-1"
                >
                  Open in Gmail <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="bg-background rounded-xl border border-border/40 overflow-hidden">
          {list.isLoading ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">
              Loading inbox…
            </div>
          ) : list.error ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-sm text-rose-600">
              <AlertCircle className="w-5 h-5" />
              Failed to load Gmail inbox.
            </div>
          ) : allMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-muted-foreground text-sm">
              <Inbox className="w-5 h-5" />
              Your inbox is empty.
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-muted-foreground text-sm">
              <Search className="w-5 h-5" />
              No messages match "{search}".
            </div>
          ) : (
            <div className="divide-y">
              {messages.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setOpenId(m.id)}
                  className={cn(
                    "w-full flex flex-col md:flex-row md:items-start gap-2 md:gap-4 px-4 md:px-6 py-4 text-left bg-background transition-colors hover:bg-violet-100 dark:hover:bg-violet-900/40",
                    m.unread && "bg-blue-50/40 dark:bg-background",
                  )}
                  data-testid={`gmail-message-${m.id}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span
                        className={cn(
                          "truncate",
                          m.unread ? "font-semibold text-foreground" : "font-medium text-foreground/85",
                        )}
                      >
                        {fromName(m.from)}
                      </span>
                      {m.unread && (
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 flex-shrink-0" />
                      )}
                    </div>
                    <div
                      className={cn(
                        "text-sm truncate",
                        m.unread ? "text-foreground" : "text-foreground/80",
                      )}
                    >
                      {m.subject}
                    </div>
                    <div className="text-xs text-muted-foreground truncate mt-0.5">{m.snippet}</div>
                  </div>
                  <div className="text-[11px] text-muted-foreground whitespace-nowrap md:pt-1 self-end md:self-auto">
                    {formatDate(m.date)}
                  </div>
                </button>
              ))}
            </div>
          )}
          </div>
          {!q && list.hasNextPage && (
            <div className="flex justify-center py-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => list.fetchNextPage()}
                disabled={list.isFetchingNextPage}
                data-testid="gmail-load-more"
              >
                {list.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
