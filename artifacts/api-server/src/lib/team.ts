import { eq, inArray } from "drizzle-orm";
import { db, teamMembers } from "@workspace/db";
import { clerkClient } from "@clerk/express";

export async function getVisibleUserIds(userId: string): Promise<string[]> {
  const memberships = await db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.userId, userId));

  if (memberships.length === 0) return [userId];

  const teamIds = memberships.map((m) => m.teamId);
  const allMembers = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(inArray(teamMembers.teamId, teamIds));

  const ids = new Set<string>([userId, ...allMembers.map((m) => m.userId)]);
  return Array.from(ids);
}

export async function getUserEmail(userId: string): Promise<string> {
  try {
    const user = await clerkClient.users.getUser(userId);
    return user.primaryEmailAddress?.emailAddress?.toLowerCase() ?? "";
  } catch {
    return "";
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
