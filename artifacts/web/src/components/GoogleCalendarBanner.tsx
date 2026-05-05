/**
 * Banner shown at the top of the Appointments page that lets the user
 * (a) see whether the Google Calendar integration is connected,
 * (b) "claim" the calendar for their account if no one has yet, and
 * (c) trigger an on-demand pull from Google.
 *
 * Talks to /api/google-calendar/{status,connect,sync} — the OAuth
 * authorization itself is done outside the app via Replit's Connectors
 * dialog.
 */

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarX, RefreshCw } from "lucide-react";
import { useUser } from "@clerk/clerk-react";
import { customFetch, getListAppointmentsQueryKey } from "@workspace/api-client-react";

type Status = {
  connected: boolean;
  ownerUserId: string | null;
  lastSyncedAt: string | null;
};

// Thin wrapper around the codegen'd customFetch — it already handles
// the Replit base URL, Clerk auth, and JSON parsing.
function call<T = any>(path: string, init?: RequestInit): Promise<T> {
  return customFetch<T>(path, init);
}

export function GoogleCalendarBanner() {
  const { user } = useUser();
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
  }, []);

  const connect = async () => {
    setBusy(true);
    try {
      const data = await call<{ stats: any }>("/api/google-calendar/connect", { method: "POST" });
      toast({
        title: "Google Calendar linked",
        description: `${data.stats?.inserted ?? 0} new, ${data.stats?.updated ?? 0} updated`,
      });
      qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
      await refresh();
    } catch (err: any) {
      // 409 = first-claim-wins; another agent already owns it.
      const msg = String(err?.message ?? "");
      if (msg.includes("409") || msg.includes("already_claimed")) {
        toast({
          title: "Calendar already linked",
          description: "Another agent has already linked this Google Calendar.",
          variant: "destructive",
        });
        await refresh();
      } else {
        toast({ title: "Could not link calendar", variant: "destructive" });
      }
    } finally {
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

  if (!status) return null;

  // Not connected at the Replit level — point the user at the
  // integration setup. We can't pop the OAuth dialog from here.
  if (!status.connected) {
    return (
      <div className="mb-4 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
        <CalendarX className="h-5 w-5 flex-shrink-0 text-amber-600" />
        <div className="flex-1">
          <p className="font-medium text-amber-900">Google Calendar isn't connected</p>
          <p className="mt-0.5 text-xs text-amber-800">
            Authorize it from the Replit Connectors panel to enable two-way sync.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={refresh} disabled={busy}>
          Recheck
        </Button>
      </div>
    );
  }

  // Connected, but nobody has claimed it for the CRM yet.
  if (!status.ownerUserId) {
    return (
      <div className="mb-4 flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
        <CalendarCheck className="h-5 w-5 flex-shrink-0 text-blue-600" />
        <div className="flex-1">
          <p className="font-medium text-blue-900">Google Calendar ready</p>
          <p className="mt-0.5 text-xs text-blue-800">
            Link it to your account to start two-way sync.
          </p>
        </div>
        <Button size="sm" onClick={connect} disabled={busy}>
          Link to my account
        </Button>
      </div>
    );
  }

  const mine = status.ownerUserId === user?.id;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <CalendarCheck className="h-5 w-5 flex-shrink-0 text-emerald-600" />
      <div className="flex-1">
        <p className="font-medium text-emerald-900">
          Google Calendar synced{mine ? "" : " (linked to another agent)"}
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
    </div>
  );
}
