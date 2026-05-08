import { Router } from "express";
import { eq, and } from "drizzle-orm";
import { db, userStateLicenses } from "@workspace/db";

const router = Router();

router.get("/users/me/state-licenses", async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(userStateLicenses)
      .where(eq(userStateLicenses.clerkUserId, req.userId!))
      .orderBy(userStateLicenses.stateName);
    res.json(rows);
  } catch (err) {
    req.log.error({ err }, "Failed to load state licenses");
    res.status(500).json({ error: "Failed to load state licenses" });
  }
});

router.put("/users/me/state-licenses/:stateAbbr", async (req, res) => {
  try {
    const userId = req.userId!;
    const stateAbbr = req.params.stateAbbr.toUpperCase().slice(0, 3);
    const stateName = String(req.body?.stateName ?? "").trim().slice(0, 60);
    const licenseNumber = String(req.body?.licenseNumber ?? "").trim().slice(0, 100);

    if (!stateName) {
      res.status(400).json({ error: "stateName is required" });
      return;
    }

    const [row] = await db
      .insert(userStateLicenses)
      .values({ clerkUserId: userId, stateAbbr, stateName, licenseNumber, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [userStateLicenses.clerkUserId, userStateLicenses.stateAbbr],
        set: { licenseNumber, updatedAt: new Date() },
      })
      .returning();

    res.json(row);
  } catch (err) {
    req.log.error({ err }, "Failed to save state license");
    res.status(500).json({ error: "Failed to save state license" });
  }
});

router.delete("/users/me/state-licenses/:stateAbbr", async (req, res) => {
  try {
    const userId = req.userId!;
    const stateAbbr = req.params.stateAbbr.toUpperCase();
    await db
      .delete(userStateLicenses)
      .where(
        and(
          eq(userStateLicenses.clerkUserId, userId),
          eq(userStateLicenses.stateAbbr, stateAbbr),
        ),
      );
    res.json({ ok: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete state license");
    res.status(500).json({ error: "Failed to delete state license" });
  }
});

export default router;
