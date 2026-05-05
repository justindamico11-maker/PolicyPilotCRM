import { db, notifications, type InsertNotification } from "@workspace/db";
import { logger } from "./logger";

/**
 * Fire-and-forget helper that inserts notification rows. We never want a
 * notification failure to surface as a user-facing error on the originating
 * action (posting a note, receiving an SMS), so we swallow + log errors.
 */
export async function createNotifications(rows: InsertNotification[]): Promise<void> {
  if (rows.length === 0) return;
  try {
    await db.insert(notifications).values(rows);
  } catch (err) {
    logger.warn({ err, count: rows.length }, "Failed to create notifications");
  }
}

/** Truncate to a short preview so we don't store entire SMS bodies twice. */
export function preview(text: string, max = 120): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= max) return trimmed;
  return trimmed.slice(0, max - 1) + "…";
}
