/**
 * Google Calendar two-way sync.
 *
 * This module bridges the CRM's `appointments` table with the team
 * owner's connected Google Calendar (via Replit's Google Calendar
 * integration — see `.local/skills/integrations`).
 *
 * Outgoing (CRM → Google): every time an appointment is created or
 * deleted in the CRM we push the change to Google immediately. The
 * resulting Google event id is stored on the appointment row so we
 * can DELETE the same event later.
 *
 * Incoming (Google → CRM): a background poller calls `pullChanges`
 * every few minutes. Google returns an incremental sync token on each
 * list call; we persist it in `google_calendar_state` so subsequent
 * polls only return events that changed since the last poll.
 *
 * Limitations / scope of v1:
 * - We always operate on the user's `primary` calendar.
 * - The Replit connection is bound to the Repl owner's Google account,
 *   so all CRM agents currently share one Google calendar.
 * - Pulled events without a CRM-side `appointmentId` extended property
 *   become brand-new appointments owned by the calendar's
 *   `ownerUserId` (set the first time `getCalendarStatus` is hit).
 */

import { ReplitConnectors } from "@replit/connectors-sdk";
import { eq } from "drizzle-orm";
import { db, appointments, googleCalendarState } from "@workspace/db";
import { logger } from "./logger";
import { randomUUID } from "crypto";

const CALENDAR_ID = "primary";

// Cached client — the SDK itself handles token refresh on every call,
// so we can safely keep one instance for the life of the process.
const connectors = new ReplitConnectors();

type GoogleEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
};

type ListResponse = {
  items?: GoogleEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
};

/** True if the Replit Google Calendar connector is currently authorized. */
export async function isGoogleCalendarConnected(): Promise<boolean> {
  try {
    const res = await connectors.proxy(
      "google-calendar",
      "/calendar/v3/users/me/calendarList?maxResults=1",
      { method: "GET" },
    );
    return res.ok;
  } catch (err) {
    logger.debug({ err }, "Google Calendar connection check failed");
    return false;
  }
}

/**
 * Push a CRM appointment to Google Calendar. Creates a new event the
 * first time, or PATCHes the existing one if `googleEventId` is
 * already populated. Tagged with an `appointmentId` extended property
 * so the incoming poller can recognize it as our own and skip it.
 */
export async function pushAppointment(
  appt: typeof appointments.$inferSelect,
): Promise<{ eventId: string } | null> {
  const start = new Date(appt.date);
  if (isNaN(start.getTime())) {
    logger.warn({ id: appt.id, date: appt.date }, "Skipping push: invalid date");
    return null;
  }
  // Default to a 30-minute meeting since we don't store an end time.
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  const body = {
    summary: appt.leadName || "Appointment",
    description:
      [
        `Lead: ${appt.leadName}`,
        appt.phone ? `Phone: ${appt.phone}` : null,
        appt.notes ? `\nNotes:\n${appt.notes}` : null,
        `\n— Synced from PolicyPilot (lead ${appt.leadId})`,
      ]
        .filter(Boolean)
        .join("\n"),
    location: appt.address || undefined,
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() },
    extendedProperties: {
      private: {
        appointmentId: appt.id,
        leadId: appt.leadId,
        source: "policypilot",
      },
    },
  };

  try {
    const path = appt.googleEventId
      ? `/calendar/v3/calendars/${CALENDAR_ID}/events/${appt.googleEventId}`
      : `/calendar/v3/calendars/${CALENDAR_ID}/events`;
    const res = await connectors.proxy("google-calendar", path, {
      method: appt.googleEventId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      logger.warn(
        { id: appt.id, status: res.status, body: text.slice(0, 300) },
        "Google Calendar push failed",
      );
      return null;
    }
    const created = (await res.json()) as GoogleEvent;
    await db
      .update(appointments)
      .set({ googleEventId: created.id, googleSyncedAt: new Date() })
      .where(eq(appointments.id, appt.id));
    return { eventId: created.id };
  } catch (err) {
    logger.warn({ err, id: appt.id }, "Google Calendar push threw");
    return null;
  }
}

/** Delete a previously-pushed event from Google Calendar. */
export async function deleteAppointmentFromGoogle(
  googleEventId: string,
): Promise<void> {
  try {
    const res = await connectors.proxy(
      "google-calendar",
      `/calendar/v3/calendars/${CALENDAR_ID}/events/${googleEventId}`,
      { method: "DELETE" },
    );
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      logger.warn({ status: res.status, googleEventId }, "Google Calendar delete failed");
    }
  } catch (err) {
    logger.warn({ err, googleEventId }, "Google Calendar delete threw");
  }
}

/**
 * Pull events that changed since the last poll and reconcile into the
 * appointments table.
 *
 * On the very first call (no syncToken yet) Google requires a full
 * list so we ask only for events from the last 7 days forward to keep
 * the import small. Subsequent calls reuse the syncToken and only get
 * deltas.
 *
 * Events that originated from PolicyPilot itself (carry our
 * `appointmentId` extended property and we already have a row) are
 * skipped — we trust our own data and don't want a write/read loop.
 */
export async function pullChanges(): Promise<{ inserted: number; updated: number; deleted: number; skipped: number }> {
  const stats = { inserted: 0, updated: 0, deleted: 0, skipped: 0 };

  // Load (or create) the singleton state row.
  const [state] = await db
    .select()
    .from(googleCalendarState)
    .where(eq(googleCalendarState.calendarId, CALENDAR_ID));
  const ownerUserId = state?.ownerUserId ?? null;
  if (!ownerUserId) {
    // No agent has claimed the calendar yet — nothing to attribute
    // pulled events to. The poller is a no-op until /api/google-calendar/connect is hit.
    return stats;
  }

  const params = new URLSearchParams();
  params.set("showDeleted", "true");
  params.set("singleEvents", "true");
  if (state?.syncToken) {
    params.set("syncToken", state.syncToken);
  } else {
    // First sync — only look at events from a week ago through 90 days
    // out. Without a timeMax, recurring events (birthdays, weekly
    // standups, etc.) expand into years of instances and overwhelm
    // the appointment list.
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const until = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString();
    params.set("timeMin", since);
    params.set("timeMax", until);
  }

  let pageToken: string | undefined;
  let nextSyncToken: string | undefined = state?.syncToken ?? undefined;

  do {
    if (pageToken) params.set("pageToken", pageToken);
    else params.delete("pageToken");

    const res = await connectors.proxy(
      "google-calendar",
      `/calendar/v3/calendars/${CALENDAR_ID}/events?${params.toString()}`,
      { method: "GET" },
    );

    if (res.status === 410) {
      // syncToken expired — clear it and bail; next run will do a full re-init.
      logger.info("Google Calendar syncToken invalidated; resetting");
      await db
        .update(googleCalendarState)
        .set({ syncToken: null })
        .where(eq(googleCalendarState.calendarId, CALENDAR_ID));
      return stats;
    }
    if (!res.ok) {
      logger.warn({ status: res.status }, "Google Calendar list failed");
      return stats;
    }

    const data = (await res.json()) as ListResponse;
    pageToken = data.nextPageToken;
    if (data.nextSyncToken) nextSyncToken = data.nextSyncToken;

    for (const ev of data.items ?? []) {
      await reconcileEvent(ev, ownerUserId, stats);
    }
  } while (pageToken);

  await db
    .update(googleCalendarState)
    .set({ syncToken: nextSyncToken ?? null, lastSyncedAt: new Date() })
    .where(eq(googleCalendarState.calendarId, CALENDAR_ID));

  return stats;
}

async function reconcileEvent(
  ev: GoogleEvent,
  ownerUserId: string,
  stats: { inserted: number; updated: number; deleted: number; skipped: number },
): Promise<void> {
  const tagged = ev.extendedProperties?.private?.appointmentId;

  // Cancellation — delete the matching local row. Match by
  // googleEventId in either direction.
  if (ev.status === "cancelled") {
    const [existing] = await db
      .select()
      .from(appointments)
      .where(eq(appointments.googleEventId, ev.id))
      .limit(1);
    if (existing) {
      await db.delete(appointments).where(eq(appointments.id, existing.id));
      stats.deleted++;
    } else {
      stats.skipped++;
    }
    return;
  }

  // Only import timed events. All-day events (start.date set, no
  // dateTime) are almost always birthdays, holidays, or anniversaries
  // pulled in from secondary calendars — they aren't real CRM
  // appointments and recurring ones explode into hundreds of yearly
  // instances which look like duplicates to the user.
  const startIso = ev.start?.dateTime;
  if (!startIso) {
    stats.skipped++;
    return;
  }

  // Look up existing CRM row by (a) the appointmentId tag if Google
  // gives us one, then (b) googleEventId on the row.
  let existing: typeof appointments.$inferSelect | undefined;
  if (tagged) {
    [existing] = await db
      .select()
      .from(appointments)
      .where(eq(appointments.id, tagged))
      .limit(1);
  }
  if (!existing) {
    [existing] = await db
      .select()
      .from(appointments)
      .where(eq(appointments.googleEventId, ev.id))
      .limit(1);
  }

  if (existing) {
    // Self-write guard: if Google is just echoing back an event we
    // pushed ourselves and nothing meaningful changed (start time +
    // location match), skip the update entirely. This prevents the
    // CRM-owned `notes` field from being clobbered by the Google
    // description we generated, and avoids future write-loops if we
    // ever add a PATCH hook on appointments.
    const sameStart = existing.date === startIso;
    const sameLocation = (ev.location ?? "") === (existing.address ?? "");
    const isOurOwnEcho =
      tagged === existing.id && existing.googleEventId === ev.id;
    if (isOurOwnEcho && sameStart && sameLocation) {
      stats.skipped++;
      return;
    }

    // Real external edit — bring date/location/notes in line with
    // Google. Lead name/phone are owned by the CRM so we don't touch
    // them.
    await db
      .update(appointments)
      .set({
        date: startIso,
        address: ev.location ?? existing.address,
        notes: ev.description ?? existing.notes,
        googleEventId: ev.id,
        googleSyncedAt: new Date(),
      })
      .where(eq(appointments.id, existing.id));
    stats.updated++;
    return;
  }

  // Brand new event from Google — create a CRM appointment shell. The
  // agent can later open it and link it to a lead from the UI.
  await db.insert(appointments).values({
    id: randomUUID(),
    userId: ownerUserId,
    leadId: "",
    leadName: ev.summary ?? "(from Google Calendar)",
    phone: "",
    address: ev.location ?? "",
    date: startIso,
    notes: ev.description ?? "",
    agentPhone: "",
    reminderSent24h: false,
    reminderSent1h: false,
    googleEventId: ev.id,
    googleSyncedAt: new Date(),
  });
  stats.inserted++;
}

/**
 * Claim ownership of the connected Google Calendar for a given user.
 *
 * First-claim-wins: once a user has claimed the calendar, subsequent
 * agents calling `connect` are a no-op. This prevents one agent from
 * silently re-attributing all imported events to themselves. Use
 * `force=true` (admin path) to override.
 *
 * Returns the current owner so the caller can show a useful message.
 */
export async function setCalendarOwner(
  userId: string,
  opts: { force?: boolean } = {},
): Promise<{ ownerUserId: string; claimed: boolean }> {
  const [existing] = await db
    .select()
    .from(googleCalendarState)
    .where(eq(googleCalendarState.calendarId, CALENDAR_ID));

  if (existing?.ownerUserId && !opts.force) {
    return { ownerUserId: existing.ownerUserId, claimed: existing.ownerUserId === userId };
  }

  if (existing) {
    await db
      .update(googleCalendarState)
      .set({ ownerUserId: userId })
      .where(eq(googleCalendarState.calendarId, CALENDAR_ID));
  } else {
    await db.insert(googleCalendarState).values({
      calendarId: CALENDAR_ID,
      ownerUserId: userId,
      syncToken: null,
      lastSyncedAt: null,
    });
  }
  return { ownerUserId: userId, claimed: true };
}

/** Snapshot for the UI: connected? when did we last sync? who owns it? */
export async function getCalendarStatus(): Promise<{
  connected: boolean;
  ownerUserId: string | null;
  lastSyncedAt: string | null;
}> {
  const connected = await isGoogleCalendarConnected();
  const [state] = await db
    .select()
    .from(googleCalendarState)
    .where(eq(googleCalendarState.calendarId, CALENDAR_ID));
  return {
    connected,
    ownerUserId: state?.ownerUserId ?? null,
    lastSyncedAt: state?.lastSyncedAt ? state.lastSyncedAt.toISOString() : null,
  };
}
