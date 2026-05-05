import { Router } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import { db, leads, leadActivity } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";
import { getProfilesByIds, formatDisplayName } from "../lib/users";

const router = Router();

router.get("/leads/:id/activity", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const visibleIds = await getVisibleUserIds(userId);

    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));

    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const rows = await db
      .select()
      .from(leadActivity)
      .where(eq(leadActivity.leadId, leadId))
      .orderBy(desc(leadActivity.createdAt))
      .limit(200);

    // Hydrate `userName` so the timeline can show "Sent by Jane Doe" instead
    // of nothing (or an email). Activity rows can have a null userId (e.g.
    // inbound calls/SMS where we don't know the agent), so guard for that.
    const profileIds = rows
      .map((r) => r.userId)
      .filter((id): id is string => !!id);
    const profileMap = await getProfilesByIds(profileIds);

    res.json(
      rows.map((r) => {
        const p = r.userId ? profileMap.get(r.userId) : undefined;
        const userName = p
          ? p.displayName || formatDisplayName(p)
          : "";
        return {
          ...r,
          createdAt: r.createdAt.toISOString(),
          userName,
        };
      }),
    );
  } catch (err) {
    req.log.error({ err }, "Failed to get lead activity");
    res.status(500).json({ error: "Failed to get lead activity" });
  }
});

export default router;
