import { Router } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import { db, leads, leadNotes } from "@workspace/db";
import { getVisibleUserIds, getUserEmail } from "../lib/team";

const router = Router();

router.get("/leads/:id/notes", async (req, res) => {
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
      .from(leadNotes)
      .where(eq(leadNotes.leadId, leadId))
      .orderBy(desc(leadNotes.createdAt))
      .limit(200);

    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
  } catch (err) {
    req.log.error({ err }, "Failed to list notes");
    res.status(500).json({ error: "Failed to list notes" });
  }
});

router.post("/leads/:id/notes", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const content = String(req.body?.content ?? "").trim();
    if (!content) {
      res.status(400).json({ error: "Note content is required" });
      return;
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const myEmail = await getUserEmail(userId);
    const [note] = await db
      .insert(leadNotes)
      .values({
        leadId,
        authorUserId: userId,
        authorEmail: myEmail,
        content,
      })
      .returning();

    res.status(201).json({ ...note, createdAt: note.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to add note");
    res.status(500).json({ error: "Failed to add note" });
  }
});

router.delete("/leads/:id/notes/:noteId", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const noteId = Number(req.params.noteId);
    if (!Number.isFinite(noteId)) {
      res.status(400).json({ error: "Invalid note id" });
      return;
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const [note] = await db
      .select()
      .from(leadNotes)
      .where(and(eq(leadNotes.id, noteId), eq(leadNotes.leadId, leadId)));
    if (!note) {
      res.status(404).json({ error: "Note not found" });
      return;
    }
    // Team members have full delete access on notes for any lead they can see
    await db.delete(leadNotes).where(eq(leadNotes.id, noteId));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete note");
    res.status(500).json({ error: "Failed to delete note" });
  }
});

export default router;
