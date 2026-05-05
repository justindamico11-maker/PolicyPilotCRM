/**
 * Per-agent Google Calendar connect / disconnect banner shown at the
 * top of the Appointments page.
 *
 * - Polls /api/google-calendar/status to know whether the current
 *   agent has signed in with Google yet.
 * - "Connect Google Calendar" hits /oauth/url to mint a signed Google
 *   consent URL, then redirects the browser to it. After the user
 *   grants access, Google bounces back to /api/google-calendar/oauth/
 *   callback which redirects to /appointments?gcal=connected.
 * - "Disconnect" revokes the refresh token at Google and deletes the
 *   user's row server-side.
 */

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, RefreshCw, Unlink } from "lucide-react";
import { customFetch, getListAppointmentsQueryKey } from "@workspace/api-client-react";

type Status = {
  configured: boolean;
  connected: boolean;
  email: string | null;
  lastSyncedAt: string | null;
};

function call<T = any>(path: string, init?: RequestInit): Promise<T> {
  return customFetch<T>(path, init);
}

export function GoogleCalendarBanner() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      setStatus(await call<Status>("/api/google-calendar/status"));
    } catch {
      /* swallow */
    }
  };

  useEffect(() => {
    refresh();
    // If we just landed back from the OAuth callback, surface the
    // outcome and refresh appointments.
    const params = new URLSearchParams(window.location.search);
    const gcal = params.get("gcal");
    if (gcal) {
      params.delete("gcal");
      const qs = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
      if (gcal === "connected") {
        toast({ title: "Google Calendar connected" });
        qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
      } else if (gcal === "denied") {
        toast({ title: "Google sign-in cancelled", variant: "destructive" });
      } else {
        toast({ title: "Could not connect Google Calendar", variant: "destructive" });
      }
    }
  }, []);

  const connect = async () => {
    setBusy(true);
    try {
      const { url } = await call<{ url: string }>("/api/google-calendar/oauth/url", { method: "POST" });
      // Full-page redirect — Google's consent screen blocks framing.
      window.location.href = url;
    } catch {
      toast({ title: "Could not start Google sign-in", variant: "destructive" });
      setBusy(false);
    }
  };

  const syncNow = async () => {
    setBusy(true);
    try {
      const data = await call<{ stats: any }>("/api/google-calendar/sync", { method: "POST" });
      toast({
        title: "Synced",
        description: `${data.stats?.inserted ?? 0} new, ${data.stats?.updated ?? 0} updated, ${data.stats?.deleted ?? 0} removed`,
      });
      qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
      await refresh();
    } catch {
      toast({ title: "Sync failed", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!confirm("Disconnect Google Calendar? Existing appointments will stay in PolicyPilot but will no longer sync.")) return;
    setBusy(true);
    try {
      await call("/api/google-calendar/disconnect", { method: "POST" });
      toast({ title: "Google Calendar disconnected" });
      await refresh();
    } catch {
      toast({ title: "Could not disconnect", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (!status) return null;

  if (!status.configured) {
    // Owner hasn't supplied OAuth credentials yet — hide the banner so
    // it doesn't confuse end users.
    return null;
  }

  if (!status.connected) {
    return (
      <div className="mb-4 flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
        <svg className="h-5 w-5 flex-shrink-0" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8c-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4C12.955 4 4 12.955 4 24s8.955 20 20 20s20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>
          <path fill="#FF3D00" d="m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4C16.318 4 9.656 8.337 6.306 14.691z"/>
          <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>
          <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002l6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/>
        </svg>
        <div className="flex-1">
          <p className="font-medium text-blue-900">Connect your Google Calendar</p>
          <p className="mt-0.5 text-xs text-blue-800">
            Sign in with Google to sync appointments both ways with your personal calendar.
          </p>
        </div>
        <Button size="sm" onClick={connect} disabled={busy}>
          Sign in with Google
        </Button>
      </div>
    );
  }

  return (
    <div className="mb-4 flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <CalendarCheck className="h-5 w-5 flex-shrink-0 text-emerald-600" />
      <div className="flex-1 min-w-0">
        <p className="font-medium text-emerald-900 truncate">
          Synced with {status.email ?? "your Google Calendar"}
        </p>
        <p className="mt-0.5 text-xs text-emerald-800">
          {status.lastSyncedAt
            ? `Last sync ${new Date(status.lastSyncedAt).toLocaleString()}`
            : "Waiting for first poll"}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={syncNow} disabled={busy}>
        <RefreshCw className={`mr-1 h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
        Sync now
      </Button>
      <Button size="sm" variant="ghost" onClick={disconnect} disabled={busy} className="text-muted-foreground hover:text-destructive">
        <Unlink className="mr-1 h-3.5 w-3.5" />
        Disconnect
      </Button>
    </div>
  );
}
