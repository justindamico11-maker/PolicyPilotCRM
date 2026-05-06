/**
 * Seed default outreach scripts for a brand-new agent so they have something
 * to send the moment they bulk-text leads. Idempotent: only inserts a script
 * for a given category if the user doesn't already own one.
 */
import { eq } from "drizzle-orm";
import { db, callScripts } from "@workspace/db";
import { randomUUID } from "crypto";

const DEFAULTS = [
  {
    category: "fresh_outreach" as const,
    name: "Fresh Outreach (default)",
    content: `Hi {{firstName}}, this is your local mortgage protection specialist. Congrats on the home — quick question: do you have a plan to protect your mortgage if something happens? Takes 30 seconds to check. Mind if I send a short video?`,
  },
  {
    category: "aged_outreach" as const,
    name: "Aged Re-engagement (default)",
    content: `Hey {{firstName}}, circling back — I help homeowners around your area with {{mortgageCompany}} make sure their family keeps the home if life throws a curveball. Worth a 5-min chat this week?`,
  },
  {
    category: "auto_reply_system" as const,
    name: "Auto-Reply System Prompt",
    content: `You are an SMS assistant for a mortgage protection insurance agent. Keep replies under 320 chars, plain text, no emojis. Be warm, helpful, never pushy. If the lead picks a time, confirm it.`,
  },
] as const;

/**
 * Seed the default scripts ONLY for a brand-new agent who has zero scripts at
 * all. Once the agent has at least one script (default, imported, or
 * hand-written), we never re-seed — otherwise deleting a default would just
 * make it reappear on the next page load.
 */
export async function seedDefaultScripts(userId: string): Promise<void> {
  const [anyExisting] = await db
    .select({ id: callScripts.id })
    .from(callScripts)
    .where(eq(callScripts.ownerUserId, userId))
    .limit(1);
  if (anyExisting) return;

  for (const def of DEFAULTS) {
    await db.insert(callScripts).values({
      id: randomUUID(),
      ownerUserId: userId,
      teamId: null,
      name: def.name,
      content: def.content,
      category: def.category,
    });
  }
}
