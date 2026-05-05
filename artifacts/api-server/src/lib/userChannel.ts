import { eq } from "drizzle-orm";
import { db, users } from "@workspace/db";
import type { MessageChannelPref } from "./messageSend";

/**
 * Look up the user's preferred outbound messaging channel. Falls back to
 * "twilio" when no row exists or the value is unrecognized — keeping the
 * historical behaviour for any user who hasn't picked SendBlue yet.
 */
export async function getUserDefaultChannel(userId: string): Promise<MessageChannelPref> {
  try {
    const [row] = await db
      .select({ channel: users.defaultMessageChannel })
      .from(users)
      .where(eq(users.clerkUserId, userId));
    return normalizeChannel(row?.channel);
  } catch {
    return "twilio";
  }
}

export function normalizeChannel(value: unknown): MessageChannelPref {
  if (value === "sendblue" || value === "auto") return value;
  return "twilio";
}
