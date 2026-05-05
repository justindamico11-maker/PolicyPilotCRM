import { Router } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import { db, leads, leadNotes, noteMentions } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";
import { upsertUserFromClerk, getProfilesByIds, formatDisplayName } from "../lib/users";
import { createNotifications, preview } from "../lib/notifications";

const router = Router();

type HydratedMention = { userId: string; displayName: string };
type HydratedNote = {
  id: number;
  leadId: string;
  authorUserId: string;
  authorEmail: string;
  authorName: string;
  content: string;
  createdAt: string;
  mentions: HydratedMention[];
};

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

    if (rows.length === 0) {
      res.json([] as HydratedNote[]);
      return;
    }

    // Pull all mentions for these notes in one shot.
    const noteIds = rows.map((n) => n.id);
    const mentionRows = await db
      .select()
      .from(noteMentions)
      .where(inArray(noteMentions.noteId, noteIds));

    // Hydrate every author + mentioned user in a single batched profile fetch.
    const profileIds = new Set<string>();
    rows.forEach((n) => profileIds.add(n.authorUserId));
    mentionRows.forEach((m) => profileIds.add(m.mentionedUserId));
    const profileMap = await getProfilesByIds(Array.from(profileIds));

    const mentionsByNote = new Map<number, HydratedMention[]>();
    for (const m of mentionRows) {
      const p = profileMap.get(m.mentionedUserId);
      const list = mentionsByNote.get(m.noteId) ?? [];
      list.push({
        userId: m.mentionedUserId,
        displayName: p?.displayName || formatDisplayName(p ?? { email: "" }),
      });
      mentionsByNote.set(m.noteId, list);
    }

    const out: HydratedNote[] = rows.map((n) => {
      const p = profileMap.get(n.authorUserId);
      const authorName =
        p?.displayName || formatDisplayName(p ?? { email: n.authorEmail });
      return {
        id: n.id,
        leadId: n.leadId,
        authorUserId: n.authorUserId,
        authorEmail: n.authorEmail,
        authorName,
        content: n.content,
        createdAt: n.createdAt.toISOString(),
        mentions: mentionsByNote.get(n.id) ?? [],
      };
    });

    res.json(out);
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
    const rawMentions = Array.isArray(req.body?.mentionedUserIds)
      ? (req.body.mentionedUserIds as unknown[]).map((x) => String(x)).filter(Boolean)
      : [];

    const visibleIds = await getVisibleUserIds(userId);
    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    // Make sure my profile row exists so downstream renders find me.
    const me = await upsertUserFromClerk(userId);

    const [note] = await db
      .insert(leadNotes)
      .values({
        leadId,
        authorUserId: userId,
        authorEmail: me.email,
        content,
      })
      .returning();

    // Only allow mentioning teammates (i.e. users sharing a visible team).
    const allowedMentionIds = rawMentions.filter(
      (id) => id !== userId && visibleIds.includes(id),
    );
    const uniqueMentionIds = Array.from(new Set(allowedMentionIds));

    let mentions: HydratedMention[] = [];
    if (uniqueMentionIds.length > 0) {
      await db
        .insert(noteMentions)
        .values(
          uniqueMentionIds.map((mid) => ({
            noteId: note!.id,
            mentionedUserId: mid,
          })),
        )
        .onConflictDoNothing();
      const profileMap = await getProfilesByIds(uniqueMentionIds);
      mentions = uniqueMentionIds.map((mid) => {
        const p = profileMap.get(mid);
        return {
          userId: mid,
          displayName: p?.displayName || formatDisplayName(p ?? { email: "" }),
        };
      });

      // Fire one bell-notification per mentioned teammate (never the author).
      const authorName = me.displayName || formatDisplayName(me) || "A teammate";
      await createNotifications(
        uniqueMentionIds.map((mid) => ({
          userId: mid,
          type: "mention" as const,
          leadId: note!.leadId,
          noteId: note!.id,
          title: `${authorName} mentioned you in a note`,
          body: preview(content),
        })),
      );
    }

    const out: HydratedNote = {
      id: note!.id,
      leadId: note!.leadId,
      authorUserId: note!.authorUserId,
      authorEmail: note!.authorEmail,
      authorName: me.displayName || formatDisplayName(me),
      content: note!.content,
      createdAt: note!.createdAt.toISOString(),
      mentions,
    };

    res.status(201).json(out);
  } catch (err) {
    req.log.error({ err }, "Failed to add note");
    res.status(500).json({ error: "Failed to add note" });
  }
});

router.patch("/leads/:id/notes/:noteId", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const noteId = Number(req.params.noteId);
    if (!Number.isFinite(noteId)) {
      res.status(400).json({ error: "Invalid note id" });
      return;
    }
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

    const [existing] = await db
      .select()
      .from(leadNotes)
      .where(and(eq(leadNotes.id, noteId), eq(leadNotes.leadId, leadId)));
    if (!existing) {
      res.status(404).json({ error: "Note not found" });
      return;
    }
    // Only the original author can edit their own note.
    if (existing.authorUserId !== userId) {
      res.status(403).json({ error: "You can only edit your own notes" });
      return;
    }

    const [updated] = await db
      .update(leadNotes)
      .set({ content })
      .where(eq(leadNotes.id, noteId))
      .returning();

    res.json({
      id: updated!.id,
      leadId: updated!.leadId,
      content: updated!.content,
      createdAt: updated!.createdAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to edit note");
    res.status(500).json({ error: "Failed to edit note" });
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
    // Cascading FK on note_mentions.noteId cleans up mention rows automatically.
    await db.delete(leadNotes).where(eq(leadNotes.id, noteId));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete note");
    res.status(500).json({ error: "Failed to delete note" });
  }
});

export default router;
