import { eq, inArray, or, and, ilike, ne } from "drizzle-orm";
import { db, users, teamMembers, type User } from "@workspace/db";
import { clerkClient } from "@clerk/express";
import { logger } from "./logger";

const PROFILE_TTL_MS = 60_000; // re-fetch from Clerk at most once per minute

/** Build a stable display name from the available pieces. */
export function formatDisplayName(p: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): string {
  const first = (p.firstName ?? "").trim();
  const last = (p.lastName ?? "").trim();
  const full = [first, last].filter(Boolean).join(" ");
  if (full) return full;
  // Fallback to the local-part of the email if no name is set yet.
  const email = (p.email ?? "").trim();
  if (email && email.includes("@")) return email.split("@")[0]!;
  return email || "Teammate";
}

/**
 * Returns the local profile row for `clerkUserId`, refreshing email from
 * Clerk if the cached row is stale or missing. Name + phone are user-edited
 * fields, so they are NOT overwritten by Clerk on refresh.
 */
export async function upsertUserFromClerk(clerkUserId: string): Promise<User> {
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.clerkUserId, clerkUserId));

  const isFresh =
    existing && Date.now() - existing.updatedAt.getTime() < PROFILE_TTL_MS;
  if (isFresh) return existing;

  let email = existing?.email ?? "";
  let firstName = existing?.firstName ?? "";
  let lastName = existing?.lastName ?? "";

  try {
    const clerkUser = await clerkClient.users.getUser(clerkUserId);
    email =
      clerkUser.primaryEmailAddress?.emailAddress?.toLowerCase() ?? email;
    // Seed name from Clerk only if the user hasn't filled it in here yet —
    // Clerk's standard sign-up flow doesn't collect name fields by default,
    // but if the dashboard is configured to require them we still pick them up.
    if (!firstName && clerkUser.firstName) firstName = clerkUser.firstName;
    if (!lastName && clerkUser.lastName) lastName = clerkUser.lastName;
  } catch (err) {
    logger.warn({ err, clerkUserId }, "Failed to fetch Clerk user during upsert");
  }

  const displayName = formatDisplayName({ firstName, lastName, email });

  const [row] = await db
    .insert(users)
    .values({
      clerkUserId,
      email,
      firstName,
      lastName,
      phoneNumber: existing?.phoneNumber ?? "",
      displayName,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.clerkUserId,
      set: { email, firstName, lastName, displayName, updatedAt: new Date() },
    })
    .returning();
  return row!;
}

export async function getProfilesByIds(ids: string[]): Promise<Map<string, User>> {
  const map = new Map<string, User>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return map;
  const rows = await db.select().from(users).where(inArray(users.clerkUserId, unique));
  for (const r of rows) map.set(r.clerkUserId, r);
  return map;
}

export type PublicProfile = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  displayName: string;
  tutorialSeenAt: string | null;
  aiAutoReplyEnabled: boolean;
  aiAutoBookEnabled: boolean;
  /** When true, suppress the spoken recording disclosure on coached calls. */
  skipRecordingDisclosure: boolean;
  /** "twilio" (default, green SMS) | "sendblue" (blue iMessage with Twilio fallback). */
  defaultMessageChannel: "twilio" | "sendblue";
  /** Agent's commission share of net annual premium (0-100). */
  commissionPercent: number;
  /** State-issued life insurance license number (legacy single field). */
  insuranceLicenseNumber: string;
  /** Object path for the agent's digital business card image. */
  businessCardUrl: string;
  /** Object path for the agent's insurance license document image. */
  insuranceLicenseUrl: string;
};

export function toPublicProfile(u: User): PublicProfile {
  return {
    id: u.clerkUserId,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    phoneNumber: u.phoneNumber,
    displayName: u.displayName || formatDisplayName(u),
    tutorialSeenAt: u.tutorialSeenAt ? u.tutorialSeenAt.toISOString() : null,
    aiAutoReplyEnabled: u.aiAutoReplyEnabled,
    aiAutoBookEnabled: u.aiAutoBookEnabled,
    skipRecordingDisclosure: u.skipRecordingDisclosure,
    defaultMessageChannel: u.defaultMessageChannel === "sendblue" ? "sendblue" : "twilio",
    commissionPercent: u.commissionPercent,
    insuranceLicenseNumber: u.insuranceLicenseNumber ?? "",
    businessCardUrl: u.businessCardUrl ?? "",
    insuranceLicenseUrl: u.insuranceLicenseUrl ?? "",
  };
}

/**
 * Returns the set of teammates the requester can @mention — every member of
 * every team they belong to (excluding themselves), as profile rows.
 * Self-only users (no team) get an empty list.
 */
export async function searchTeamUsers(
  myUserId: string,
  query: string,
  limit = 10,
): Promise<PublicProfile[]> {
  // Find every teammate userId across every team the requester is in.
  const myTeams = await db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.userId, myUserId));
  if (myTeams.length === 0) return [];

  const teammateRows = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(inArray(teamMembers.teamId, myTeams.map((t) => t.teamId)));

  const teammateIds = Array.from(
    new Set(teammateRows.map((r) => r.userId).filter((id) => id !== myUserId)),
  );
  if (teammateIds.length === 0) return [];

  const trimmed = query.trim();
  const whereClauses = [inArray(users.clerkUserId, teammateIds)];
  if (trimmed) {
    const pattern = `%${trimmed}%`;
    whereClauses.push(
      or(
        ilike(users.firstName, pattern),
        ilike(users.lastName, pattern),
        ilike(users.displayName, pattern),
        ilike(users.email, pattern),
      )!,
    );
  }

  const rows = await db
    .select()
    .from(users)
    .where(and(...whereClauses))
    .limit(limit);
  return rows.map(toPublicProfile);
}

export { ne };
