import { Router } from "express";
import { eq, and, or, isNull, desc, inArray } from "drizzle-orm";
import { db, callScripts, SCRIPT_CATEGORIES } from "@workspace/db";
import type { ScriptCategory } from "@workspace/db";
import { randomUUID } from "crypto";
import multer from "multer";
import mammoth from "mammoth";
import { getUserTeamIds } from "../lib/team";
import { seedDefaultScripts } from "../lib/seedScripts";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

type Scope = "personal" | "team";

async function loadVisibleScript(userId: string, scriptId: string) {
  const teamIds = await getUserTeamIds(userId);
  const conditions = [eq(callScripts.ownerUserId, userId)];
  if (teamIds.length > 0) conditions.push(inArray(callScripts.teamId, teamIds));
  const [script] = await db
    .select()
    .from(callScripts)
    .where(and(eq(callScripts.id, scriptId), or(...conditions)));
  return script;
}

router.get("/scripts", async (req, res) => {
  try {
    const userId = req.userId!;
    // Lazily seed the two default outreach scripts the first time an agent
    // visits the scripts page (or the bulk SMS picker queries them).
    await seedDefaultScripts(userId).catch((e) =>
      req.log.warn({ err: e }, "Default script seeding failed"),
    );

    const teamIds = await getUserTeamIds(userId);
    const conditions = [
      and(eq(callScripts.ownerUserId, userId), isNull(callScripts.teamId))!,
    ];
    if (teamIds.length > 0) conditions.push(inArray(callScripts.teamId, teamIds));
    const rows = await db
      .select()
      .from(callScripts)
      .where(or(...conditions))
      .orderBy(desc(callScripts.updatedAt));
    res.json(rows.map((r) => ({
      ...r,
      scope: r.teamId ? "team" : "personal",
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })));
  } catch (err) {
    req.log.error({ err }, "Failed to list scripts");
    res.status(500).json({ error: "Failed to list scripts" });
  }
});

router.post("/scripts", async (req, res) => {
  try {
    const userId = req.userId!;
    const { name, content, scope, category } = req.body as {
      name?: string; content?: string; scope?: Scope; category?: string;
    };
    if (!name?.trim()) {
      res.status(400).json({ error: "name is required" });
      return;
    }
    let teamId: string | null = null;
    if (scope === "team") {
      const teamIds = await getUserTeamIds(userId);
      if (teamIds.length === 0) {
        res.status(400).json({ error: "You are not on a team — only personal scripts available." });
        return;
      }
      teamId = teamIds[0]!;
    }
    const cat: ScriptCategory =
      category && (SCRIPT_CATEGORIES as readonly string[]).includes(category)
        ? (category as ScriptCategory)
        : "general";
    const id = randomUUID();
    const [created] = await db
      .insert(callScripts)
      .values({
        id,
        ownerUserId: userId,
        teamId,
        name: name.trim(),
        content: content ?? "",
        category: cat,
      })
      .returning();
    res.json({ ...created, scope: created!.teamId ? "team" : "personal" });
  } catch (err) {
    req.log.error({ err }, "Failed to create script");
    res.status(500).json({ error: "Failed to create script" });
  }
});

router.put("/scripts/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = req.params.id;
    const existing = await loadVisibleScript(userId, id);
    if (!existing) {
      res.status(404).json({ error: "Script not found" });
      return;
    }
    // Only the owner may edit (team members can read but not edit)
    if (existing.ownerUserId !== userId) {
      res.status(403).json({ error: "Only the script owner can edit it" });
      return;
    }
    const { name, content, scope, category } = req.body as {
      name?: string; content?: string; scope?: Scope; category?: string;
    };
    const update: Partial<typeof callScripts.$inferInsert> = { updatedAt: new Date() };
    if (typeof name === "string") update.name = name.trim();
    if (typeof content === "string") update.content = content;
    if (typeof category === "string" && (SCRIPT_CATEGORIES as readonly string[]).includes(category)) {
      update.category = category as ScriptCategory;
    }
    if (scope === "personal") update.teamId = null;
    if (scope === "team") {
      const teamIds = await getUserTeamIds(userId);
      if (teamIds.length === 0) {
        res.status(400).json({ error: "You are not on a team" });
        return;
      }
      update.teamId = teamIds[0]!;
    }
    const [updated] = await db
      .update(callScripts)
      .set(update)
      .where(eq(callScripts.id, id))
      .returning();
    res.json({ ...updated, scope: updated!.teamId ? "team" : "personal" });
  } catch (err) {
    req.log.error({ err }, "Failed to update script");
    res.status(500).json({ error: "Failed to update script" });
  }
});

router.delete("/scripts/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = req.params.id;
    const existing = await loadVisibleScript(userId, id);
    if (!existing) {
      res.status(404).json({ error: "Script not found" });
      return;
    }
    if (existing.ownerUserId !== userId) {
      res.status(403).json({ error: "Only the script owner can delete it" });
      return;
    }
    await db.delete(callScripts).where(eq(callScripts.id, id));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete script");
    res.status(500).json({ error: "Failed to delete script" });
  }
});

router.post("/scripts/upload", upload.single("file"), async (req, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "No file uploaded" });
      return;
    }
    const lower = file.originalname.toLowerCase();
    let text = "";
    if (lower.endsWith(".txt") || file.mimetype.startsWith("text/")) {
      text = file.buffer.toString("utf8");
    } else if (lower.endsWith(".docx") || file.mimetype.includes("officedocument")) {
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      text = result.value;
    } else if (lower.endsWith(".pdf") || file.mimetype === "application/pdf") {
      // Lazy import to avoid pdf-parse's known startup quirk on bundlers.
      // No published types — type-check ignored intentionally.
      // @ts-expect-error pdf-parse has no @types package
      const mod = await import("pdf-parse");
      const pdfParse: (b: Buffer) => Promise<{ text: string }> =
        mod?.default ?? mod;
      const result = await pdfParse(file.buffer);
      text = result.text;
    } else {
      res.status(400).json({ error: "Unsupported file type. Upload .txt, .pdf, or .docx" });
      return;
    }
    res.json({ text: text.trim(), filename: file.originalname });
  } catch (err) {
    req.log.error({ err }, "Failed to extract script text");
    res.status(500).json({ error: "Failed to extract text from file" });
  }
});

export default router;
