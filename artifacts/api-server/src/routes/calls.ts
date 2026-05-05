import { Router } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import { db, callSessions, leads } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";
import { getCoachBySession } from "../lib/coach";

const router = Router();

router.get("/calls", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.query["leadId"] as string | undefined;
    const visibleIds = await getVisibleUserIds(userId);

    let q = db.select().from(callSessions).$dynamic();
    const conditions = [inArray(callSessions.userId, visibleIds)];
    if (leadId) conditions.push(eq(callSessions.leadId, leadId));
    q = q.where(and(...conditions));
    const rows = await q.orderBy(desc(callSessions.startedAt)).limit(100);
    res.json(rows.map((r) => ({
      ...r,
      startedAt: r.startedAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
    })));
  } catch (err) {
    req.log.error({ err }, "Failed to list call sessions");
    res.status(500).json({ error: "Failed to list call sessions" });
  }
});

async function loadVisibleSession(userId: string, sessionId: string) {
  const visibleIds = await getVisibleUserIds(userId);
  const [row] = await db
    .select()
    .from(callSessions)
    .where(and(eq(callSessions.id, sessionId), inArray(callSessions.userId, visibleIds)));
  return row;
}

router.get("/calls/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const session = await loadVisibleSession(userId, req.params.id);
    if (!session) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const [lead] = await db.select().from(leads).where(eq(leads.id, session.leadId));
    res.json({
      ...session,
      leadName: lead?.name ?? "",
      startedAt: session.startedAt.toISOString(),
      endedAt: session.endedAt?.toISOString() ?? null,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to load call session");
    res.status(500).json({ error: "Failed to load call session" });
  }
});

router.get("/calls/:id/stream", async (req, res) => {
  try {
    const userId = req.userId!;
    const sessionId = req.params.id;
    const session = await loadVisibleSession(userId, sessionId);
    if (!session) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const coach = getCoachBySession(sessionId);
    if (!coach) {
      // Session exists in DB but not in memory (probably already ended) — replay snapshot from DB and close.
      res.write(`data: ${JSON.stringify({
        type: "snapshot",
        transcript: session.transcript
          ? session.transcript.split("\n").filter(Boolean).map((l: string) => {
              // [iso] speaker: text
              const m = l.match(/^\[(.*?)\]\s+(\w+):\s+(.*)$/);
              if (!m) return null;
              return { speaker: m[2], text: m[3], at: new Date(m[1]!).getTime() };
            }).filter(Boolean)
          : [],
        suggestions: session.suggestionsLog
          ? session.suggestionsLog.split("\n").filter(Boolean).map((l: string) => {
              const m = l.match(/^\[(.*?)\]\s+(.*)$/);
              if (!m) return null;
              return { text: m[2], at: new Date(m[1]!).getTime() };
            }).filter(Boolean)
          : [],
        ended: true,
      })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: "ended" })}\n\n`);
      res.end();
      return;
    }
    coach.subscribe(res);

    // Heartbeat every 20s
    const hb = setInterval(() => {
      try { res.write(`: ping\n\n`); } catch { /* ignore */ }
    }, 20000);
    req.on("close", () => clearInterval(hb));
  } catch (err) {
    req.log.error({ err }, "Failed to open call stream");
    try { res.status(500).end(); } catch { /* ignore */ }
  }
});

router.post("/calls/:id/end", async (req, res) => {
  try {
    const userId = req.userId!;
    const session = await loadVisibleSession(userId, req.params.id);
    if (!session) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const coach = getCoachBySession(req.params.id);
    if (coach) await coach.end();
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to end session");
    res.status(500).json({ error: "Failed to end session" });
  }
});

export default router;
