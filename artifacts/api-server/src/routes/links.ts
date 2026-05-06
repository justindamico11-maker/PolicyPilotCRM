import { Router } from "express";
import { eq, and } from "drizzle-orm";
import { db, savedLinks } from "@workspace/db";
import { randomUUID } from "crypto";

const router = Router();

/** GET /api/links — list all saved links for the current user */
router.get("/links", async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(savedLinks)
      .where(eq(savedLinks.clerkUserId, req.userId!))
      .orderBy(savedLinks.createdAt);
    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() })));
  } catch (err) {
    req.log.error({ err }, "Failed to list links");
    res.status(500).json({ error: "Failed to list links" });
  }
});

/** POST /api/links — create a new saved link */
router.post("/links", async (req, res) => {
  try {
    const { title, url, description = "" } = req.body ?? {};
    if (!title || !url) {
      res.status(400).json({ error: "title and url are required" });
      return;
    }
    const [row] = await db
      .insert(savedLinks)
      .values({
        id: randomUUID(),
        clerkUserId: req.userId!,
        title: String(title).trim().slice(0, 200),
        url: String(url).trim().slice(0, 2000),
        description: String(description).trim().slice(0, 500),
      })
      .returning();
    res.status(201).json({ ...row!, createdAt: row!.createdAt.toISOString(), updatedAt: row!.updatedAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to create link");
    res.status(500).json({ error: "Failed to create link" });
  }
});

/** PATCH /api/links/:id — update title, url, or description */
router.patch("/links/:id", async (req, res) => {
  try {
    const { title, url, description } = req.body ?? {};
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (title !== undefined) patch.title = String(title).trim().slice(0, 200);
    if (url !== undefined) patch.url = String(url).trim().slice(0, 2000);
    if (description !== undefined) patch.description = String(description).trim().slice(0, 500);

    const [row] = await db
      .update(savedLinks)
      .set(patch)
      .where(and(eq(savedLinks.id, req.params.id), eq(savedLinks.clerkUserId, req.userId!)))
      .returning();

    if (!row) { res.status(404).json({ error: "Link not found" }); return; }
    res.json({ ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to update link");
    res.status(500).json({ error: "Failed to update link" });
  }
});

/** DELETE /api/links/:id */
router.delete("/links/:id", async (req, res) => {
  try {
    await db
      .delete(savedLinks)
      .where(and(eq(savedLinks.id, req.params.id), eq(savedLinks.clerkUserId, req.userId!)));
    res.status(204).end();
  } catch (err) {
    req.log.error({ err }, "Failed to delete link");
    res.status(500).json({ error: "Failed to delete link" });
  }
});

export default router;
