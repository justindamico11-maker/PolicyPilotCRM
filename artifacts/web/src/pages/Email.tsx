import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowLeft, Mail, RefreshCw, ExternalLink, Inbox, AlertCircle, LogOut } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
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
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();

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

  const list = useQuery<{ messages: GmailMessage[] }>({
    queryKey: ["gmail", "messages"],
    queryFn: () => customFetch<{ messages: GmailMessage[] }>("/api/gmail/messages"),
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
      <div className="max-w-xl mx-auto p-8">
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
      <div className="max-w-xl mx-auto p-8">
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

  const messages = list.data?.messages ?? [];
  const openMessage = openId ? detail.data : null;

  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-border bg-card px-6 py-4 flex items-center gap-3">
        {openId && (
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setOpenId(null)}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
        )}
        <Mail className="w-5 h-5 text-rose-600" />
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-xl text-foreground leading-tight truncate">
            {openId ? "Email" : "Inbox"}
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            {status.data.email ?? "Connected"}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => list.refetch()} disabled={list.isFetching}>
          <RefreshCw className={cn("w-4 h-4 mr-2", list.isFetching && "animate-spin")} />
          Refresh
        </Button>
        <Button variant="ghost" size="sm" onClick={disconnect} title="Disconnect Gmail">
          <LogOut className="w-4 h-4 mr-2" />
          Disconnect
        </Button>
      </div>

      {openId ? (
        <div className="flex-1 overflow-y-auto p-6">
          {detail.isLoading ? (
            <div className="text-sm text-muted-foreground">Loading message…</div>
          ) : detail.error ? (
            <div className="text-sm text-rose-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" /> Failed to load message.
            </div>
          ) : openMessage ? (
            <div className="max-w-3xl mx-auto bg-card border rounded-xl p-6">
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
        <div className="flex-1 overflow-y-auto">
          {list.isLoading ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">
              Loading inbox…
            </div>
          ) : list.error ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-sm text-rose-600">
              <AlertCircle className="w-5 h-5" />
              Failed to load Gmail inbox.
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-muted-foreground text-sm">
              <Inbox className="w-5 h-5" />
              Your inbox is empty.
            </div>
          ) : (
            <div className="divide-y">
              {messages.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setOpenId(m.id)}
                  className={cn(
                    "w-full flex items-start gap-4 px-6 py-4 text-left hover:bg-muted/30 transition-colors",
                    m.unread && "bg-blue-50/40",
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
                  <div className="text-[11px] text-muted-foreground whitespace-nowrap pt-1">
                    {formatDate(m.date)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
