/**
 * Google Calendar two-way sync — per-agent edition.
 *
 * Outgoing (CRM → Google): every appointment create/delete is mirrored
 * into the *appointment owner's* personal Google Calendar (the agent
 * who created the appointment). Each agent that has signed in with
 * Google has their own row in `user_google_calendar` with their
 * refresh token.
 *
 * Incoming (Google → CRM): a poller iterates over every connected
 * agent every few minutes, asks Google for changes since the last
 * `syncToken`, and reconciles into `appointments` (owned by that
 * agent). All-day events (birthdays, holidays) and out-of-window
 * recurring instances are skipped.
 *
 * Tokens / refresh / disconnect all live in `lib/googleOAuth.ts`.
 */

import { eq, and } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, appointments, userGoogleCalendar } from "@workspace/db";
import { logger } from "./logger";
import { getAccessTokenForUser } from "./googleOAuth";

const CALENDAR_ID = "primary";
const GOOGLE_API = "https://www.googleapis.com/calendar/v3";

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

async function callApi(
  userId: string,
  path: string,
  init: RequestInit = {},
): Promise<Response | null> {
  const token = await getAccessTokenForUser(userId);
  if (!token) return null;
  return fetch(`${GOOGLE_API}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

// ─── Outgoing: CRM → Google ───────────────────────────────────────────────────

export async function pushAppointment(
  appt: typeof appointments.$inferSelect,
): Promise<{ eventId: string } | null> {
  if (!appt.userId) return null;
  const start = new Date(appt.date);
  if (isNaN(start.getTime())) {
    logger.warn({ id: appt.id, date: appt.date }, "Skipping push: invalid date");
    return null;
  }
  // Default to a 30-minute meeting since we don't store an end time.
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  const body = {
    summary: appt.leadName || "Appointment",
    description: [
      `Lead: ${appt.leadName}`,
      appt.phone ? `Phone: ${appt.phone}` : null,
      appt.meetingLink ? `Meeting link: ${appt.meetingLink}` : null,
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
      ? `/calendars/${CALENDAR_ID}/events/${appt.googleEventId}`
      : `/calendars/${CALENDAR_ID}/events`;
    const res = await callApi(appt.userId, path, {
      method: appt.googleEventId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res) return null; // user not connected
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

export async function deleteAppointmentFromGoogle(
  userId: string | null,
  googleEventId: string,
): Promise<void> {
  if (!userId) return;
  try {
    const res = await callApi(
      userId,
      `/calendars/${CALENDAR_ID}/events/${googleEventId}`,
      { method: "DELETE" },
    );
    if (!res) return;
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      logger.warn(
        { status: res.status, googleEventId, userId },
        "Google Calendar delete failed",
      );
    }
  } catch (err) {
    logger.warn({ err, googleEventId, userId }, "Google Calendar delete threw");
  }
}

// ─── Incoming: Google → CRM ───────────────────────────────────────────────────

export async function pullChangesForUser(
  userId: string,
): Promise<{ inserted: number; updated: number; deleted: number; skipped: number }> {
  const stats = { inserted: 0, updated: 0, deleted: 0, skipped: 0 };

  const [state] = await db
    .select()
    .from(userGoogleCalendar)
    .where(eq(userGoogleCalendar.userId, userId));
  if (!state) return stats;

  const params = new URLSearchParams();
  params.set("showDeleted", "true");
  params.set("singleEvents", "true");
  if (state.syncToken) {
    params.set("syncToken", state.syncToken);
  } else {
    // First sync — bound the import to the next 90 days so recurring
    // events don't explode into thousands of rows.
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const until = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString();
    params.set("timeMin", since);
    params.set("timeMax", until);
  }

  let pageToken: string | undefined;
  let nextSyncToken: string | undefined = state.syncToken ?? undefined;

  do {
    if (pageToken) params.set("pageToken", pageToken);
    else params.delete("pageToken");

    const res = await callApi(
      userId,
      `/calendars/${CALENDAR_ID}/events?${params.toString()}`,
      { method: "GET" },
    );
    if (!res) return stats;

    if (res.status === 410) {
      // syncToken invalidated — clear and retry on next tick.
      logger.info({ userId }, "Google syncToken invalidated; resetting");
      await db
        .update(userGoogleCalendar)
        .set({ syncToken: null })
        .where(eq(userGoogleCalendar.userId, userId));
      return stats;
    }
    if (!res.ok) {
      logger.warn({ status: res.status, userId }, "Google Calendar list failed");
      return stats;
    }

    const data = (await res.json()) as ListResponse;
    pageToken = data.nextPageToken;
    if (data.nextSyncToken) nextSyncToken = data.nextSyncToken;

    for (const ev of data.items ?? []) {
      await reconcileEvent(ev, userId, stats);
    }
  } while (pageToken);

  await db
    .update(userGoogleCalendar)
    .set({ syncToken: nextSyncToken ?? null, lastSyncedAt: new Date() })
    .where(eq(userGoogleCalendar.userId, userId));

  return stats;
}

async function reconcileEvent(
  ev: GoogleEvent,
  ownerUserId: string,
  stats: { inserted: number; updated: number; deleted: number; skipped: number },
): Promise<void> {
  const tagged = ev.extendedProperties?.private?.appointmentId;

  if (ev.status === "cancelled") {
    // Match by googleEventId scoped to this user (multiple users could
    // theoretically share events, but they'd each have separate rows).
    const [existing] = await db
      .select()
      .from(appointments)
      .where(
        and(eq(appointments.googleEventId, ev.id), eq(appointments.userId, ownerUserId)),
      )
      .limit(1);
    if (existing) {
      await db.delete(appointments).where(eq(appointments.id, existing.id));
      stats.deleted++;
    } else {
      stats.skipped++;
    }
    return;
  }

  // Skip all-day events (birthdays, holidays) — they aren't real CRM
  // appointments and recurring ones balloon the appointment list.
  const startIso = ev.start?.dateTime;
  if (!startIso) {
    stats.skipped++;
    return;
  }

  let existing: typeof appointments.$inferSelect | undefined;
  if (tagged) {
    [existing] = await db
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, tagged), eq(appointments.userId, ownerUserId)))
      .limit(1);
  }
  if (!existing) {
    [existing] = await db
      .select()
      .from(appointments)
      .where(
        and(eq(appointments.googleEventId, ev.id), eq(appointments.userId, ownerUserId)),
      )
      .limit(1);
  }

  if (existing) {
    // Self-write guard: skip echoes of our own pushes when nothing
    // material changed, so we don't clobber CRM-owned `notes`.
    const sameStart = existing.date === startIso;
    const sameLocation = (ev.location ?? "") === (existing.address ?? "");
    const isOurOwnEcho =
      tagged === existing.id && existing.googleEventId === ev.id;
    if (isOurOwnEcho && sameStart && sameLocation) {
      stats.skipped++;
      return;
    }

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

  // Brand new event — create a CRM shell owned by this agent.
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

/** Pull changes for every connected agent. Used by the background poller. */
export async function pullChangesForAllUsers(): Promise<void> {
  const rows = await db
    .select({ userId: userGoogleCalendar.userId })
    .from(userGoogleCalendar);
  for (const { userId } of rows) {
    try {
      const stats = await pullChangesForUser(userId);
      if (stats.inserted || stats.updated || stats.deleted) {
        logger.info({ userId, stats }, "Google Calendar pull");
      }
    } catch (err) {
      logger.warn({ err, userId }, "Google Calendar pull threw");
    }
  }
}
