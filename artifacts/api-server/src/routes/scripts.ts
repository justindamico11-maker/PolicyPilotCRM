import { Router } from "express";
import { eq, and, or, isNull, asc, inArray, sql } from "drizzle-orm";
import { db, callScripts, scriptCategoryOrder, SCRIPT_CATEGORIES } from "@workspace/db";
import type { ScriptCategory } from "@workspace/db";
import { randomUUID } from "crypto";
import multer from "multer";
import mammoth from "mammoth";
import { getUserTeamIds } from "../lib/team";
import { openaiClient } from "../lib/aiSms";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

type Scope = "personal" | "team";

/**
 * Normalize a user-supplied category. Trims whitespace, caps length at 64,
 * collapses runs of internal whitespace, and falls back to "general" for
 * empty input. Allows any string so agents can define their own "main
 * script" tabs in addition to the built-in fresh / aged / objection /
 * auto-reply categories.
 */
function sanitizeCategory(raw: unknown): ScriptCategory {
  if (typeof raw !== "string") return "general";
  const cleaned = raw.trim().replace(/\s+/g, " ").slice(0, 64);
  return (cleaned || "general") as ScriptCategory;
}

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
    const teamIds = await getUserTeamIds(userId);
    const conditions = [
      and(eq(callScripts.ownerUserId, userId), isNull(callScripts.teamId))!,
    ];
    if (teamIds.length > 0) conditions.push(inArray(callScripts.teamId, teamIds));
    const rows = await db
      .select()
      .from(callScripts)
      .where(or(...conditions))
      // Manual ordering first, then createdAt as a stable tiebreaker so
      // existing scripts (sortOrder=0 default) keep their original order
      // until the user explicitly drags them.
      .orderBy(asc(callScripts.sortOrder), asc(callScripts.createdAt));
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
    // Categories are agent-defined ("main scripts" in product terms): the
    // built-in 4 plus any custom string the agent creates. We just sanitize
    // the input — strip leading/trailing whitespace, cap length, and fall
    // back to "general" when blank — instead of restricting to the enum.
    const cat = sanitizeCategory(category);
    const id = randomUUID();
    // Append to the end of the category so newly-created scripts don't
    // jump to the top of the list. Other agents on the same team can race
    // here, but worst case two scripts share an order int and fall back
    // to createdAt for tiebreaking — harmless.
    const [{ next: nextOrder } = { next: 0 }] = await db
      .select({ next: sql<number>`COALESCE(MAX(${callScripts.sortOrder}), -1) + 1` })
      .from(callScripts)
      .where(and(eq(callScripts.ownerUserId, userId), eq(callScripts.category, cat)));
    const [created] = await db
      .insert(callScripts)
      .values({
        id,
        ownerUserId: userId,
        teamId,
        name: name.trim(),
        content: content ?? "",
        category: cat,
        sortOrder: nextOrder ?? 0,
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
    if (typeof category === "string") {
      update.category = sanitizeCategory(category);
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

/**
 * Mark a script as the agent's "primary" script for its category.
 * Enforces a single primary per (owner_user_id, category) by clearing the
 * flag on every other script in the same category first.
 *
 * Pass `{ primary: false }` to clear the flag without picking a new one.
 */
router.post("/scripts/:id/primary", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = req.params.id;
    const desired = req.body?.primary === false ? false : true;
    const existing = await loadVisibleScript(userId, id);
    if (!existing) {
      res.status(404).json({ error: "Script not found" });
      return;
    }
    if (existing.ownerUserId !== userId) {
      res.status(403).json({ error: "Only the script owner can change this" });
      return;
    }
    // Run the clear + set as a single transaction so two concurrent
    // "set primary" requests can't end up with zero or two primaries
    // for the same (owner, category).
    const updated = await db.transaction(async (tx) => {
      if (desired) {
        await tx
          .update(callScripts)
          .set({ isPrimary: false, updatedAt: new Date() })
          .where(
            and(
              eq(callScripts.ownerUserId, userId),
              eq(callScripts.category, existing.category),
            ),
          );
      }
      const [row] = await tx
        .update(callScripts)
        .set({ isPrimary: desired, updatedAt: new Date() })
        .where(eq(callScripts.id, id))
        .returning();
      return row!;
    });
    res.json({ ...updated, scope: updated.teamId ? "team" : "personal" });
  } catch (err) {
    req.log.error({ err }, "Failed to set primary script");
    res.status(500).json({ error: "Failed to set primary script" });
  }
});

/**
 * Reorder scripts within a single (owner, category) group. Body:
 *   { ids: string[] }   // the new order, top-to-bottom
 *
 * Every id must belong to the calling user and share the same category;
 * otherwise the request is rejected. Other scripts in the category are
 * left alone (their positions are preserved relative to each other but
 * pushed below the supplied list, since we assign 0..n-1 to the listed
 * ids in a transaction).
 */
/**
 * Per-user ordering of the top-level "main script" tabs (Fresh Call,
 * Aged Lead, custom categories…). The frontend merges this list with
 * the categories it discovers from the script list — anything not in
 * the saved order falls back to the built-in default order.
 */
router.get("/scripts/category-order", async (req, res) => {
  try {
    const userId = req.userId!;
    const rows = await db
      .select()
      .from(scriptCategoryOrder)
      .where(eq(scriptCategoryOrder.userId, userId))
      .orderBy(asc(scriptCategoryOrder.sortOrder));
    res.json(rows.map((r) => r.category));
  } catch (err) {
    req.log.error({ err }, "Failed to load category order");
    res.status(500).json({ error: "Failed to load category order" });
  }
});

router.post("/scripts/category-order", async (req, res) => {
  try {
    const userId = req.userId!;
    const cats = Array.isArray(req.body?.categories)
      ? (req.body.categories as unknown[])
      : [];
    if (!cats.every((c) => typeof c === "string")) {
      res.status(400).json({ error: "categories must be a string[]" });
      return;
    }
    const stringCats = (cats as string[])
      .map((c) => c.trim())
      .filter((c) => c.length > 0)
      .slice(0, 200);
    // Replace the user's full category-order list in one transaction so
    // intermediate states aren't visible to a concurrent GET.
    await db.transaction(async (tx) => {
      await tx
        .delete(scriptCategoryOrder)
        .where(eq(scriptCategoryOrder.userId, userId));
      if (stringCats.length > 0) {
        await tx.insert(scriptCategoryOrder).values(
          stringCats.map((category, i) => ({
            userId,
            category,
            sortOrder: i,
          })),
        );
      }
    });
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to save category order");
    res.status(500).json({ error: "Failed to save category order" });
  }
});

router.post("/scripts/reorder", async (req, res) => {
  try {
    const userId = req.userId!;
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]) : [];
    if (ids.length === 0 || !ids.every((x) => typeof x === "string")) {
      res.status(400).json({ error: "ids must be a non-empty string[]" });
      return;
    }
    const stringIds = ids as string[];
    const rows = await db
      .select()
      .from(callScripts)
      .where(inArray(callScripts.id, stringIds));
    if (rows.length !== stringIds.length) {
      res.status(404).json({ error: "One or more scripts not found" });
      return;
    }
    if (rows.some((r) => r.ownerUserId !== userId)) {
      res.status(403).json({ error: "You can only reorder scripts you own" });
      return;
    }
    const cats = new Set(rows.map((r) => r.category));
    if (cats.size !== 1) {
      res.status(400).json({ error: "All scripts must be in the same category" });
      return;
    }
    await db.transaction(async (tx) => {
      for (let i = 0; i < stringIds.length; i++) {
        await tx
          .update(callScripts)
          .set({ sortOrder: i, updatedAt: new Date() })
          .where(eq(callScripts.id, stringIds[i]!));
      }
    });
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to reorder scripts");
    res.status(500).json({ error: "Failed to reorder scripts" });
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

/**
 * Extract raw text from an uploaded doc and ask GPT to split it into a
 * list of named scripts. Returns the proposed scripts WITHOUT saving so
 * the agent can review/uncheck/edit names before committing them.
 *
 * Best for Google Docs exported as .docx/.pdf that contain multiple
 * sections (Opening, Discovery, Objection responses, Closing, etc.)
 * — each becomes its own script row.
 */
/**
 * Pull text from a publicly-shared Google Doc URL.
 * Requires the doc to be set to "Anyone with the link can view" — we fetch
 * the public plain-text export endpoint (no OAuth needed in that case).
 * Returns null if the URL doesn't look like a Google Doc we can read.
 */
async function fetchGoogleDocText(rawUrl: string): Promise<{ text: string; filename: string } | null> {
  // Pull the doc ID out of the typical URL forms:
  //   https://docs.google.com/document/d/<ID>/edit
  //   https://docs.google.com/document/d/<ID>/edit?usp=sharing
  //   https://docs.google.com/document/u/0/d/<ID>/...
  const match = rawUrl.match(/\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  const docId = match[1]!;
  const exportUrl = `https://docs.google.com/document/d/${docId}/export?format=txt`;
  const r = await fetch(exportUrl, { redirect: "follow" });
  if (!r.ok) return null;
  // Google returns HTML (a sign-in page) when the doc isn't public.
  const ct = r.headers.get("content-type") ?? "";
  if (ct.includes("text/html")) return null;
  const text = await r.text();
  return { text, filename: `Google Doc ${docId.slice(0, 8)}` };
}

router.post("/scripts/parse-doc", upload.single("file"), async (req, res) => {
  try {
    const file = req.file;
    const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    const pastedText = typeof req.body?.text === "string" ? req.body.text : "";
    if (!file && !url && !pastedText.trim()) {
      res.status(400).json({ error: "Provide a file, a URL, or pasted text." });
      return;
    }

    // 1) Extract raw text — either from the uploaded file or by fetching
    //    a publicly-shared Google Doc URL.
    let text = "";
    let originalName = "Imported scripts";
    if (file) {
      originalName = file.originalname;
      const lower = file.originalname.toLowerCase();
      if (lower.endsWith(".txt") || file.mimetype.startsWith("text/")) {
        text = file.buffer.toString("utf8");
      } else if (lower.endsWith(".docx") || file.mimetype.includes("officedocument")) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        text = result.value;
      } else if (lower.endsWith(".pdf") || file.mimetype === "application/pdf") {
        // @ts-expect-error pdf-parse has no @types package
        const mod = await import("pdf-parse");
        const pdfParse: (b: Buffer) => Promise<{ text: string }> = mod?.default ?? mod;
        const result = await pdfParse(file.buffer);
        text = result.text;
      } else {
        res.status(400).json({ error: "Unsupported file type. Export your Google Doc as .docx, .pdf, or .txt." });
        return;
      }
    } else if (url) {
      const fetched = await fetchGoogleDocText(url);
      if (!fetched) {
        res.status(400).json({
          error:
            "Couldn't read that link. Make sure it's a Google Doc URL set to 'Anyone with the link can view' (Share → General access).",
        });
        return;
      }
      text = fetched.text;
      originalName = fetched.filename;
    } else {
      text = pastedText;
      originalName = "Pasted scripts";
    }
    text = text.trim();
    if (!text) { res.status(400).json({ error: "The document appears to be empty." }); return; }

    // 2) Ask GPT to split into named scripts. We chunk long documents so the
    //    bottom of a long Google Doc isn't lost. ~40k chars per chunk
    //    (~10k tokens) keeps each request comfortably under model limits and
    //    leaves plenty of room for the JSON output.
    const CHUNK = 40000;
    const chunks: string[] = [];
    if (text.length <= CHUNK) {
      chunks.push(text);
    } else {
      // Try to split on blank lines so we don't cut a script in half.
      let remaining = text;
      while (remaining.length > 0) {
        if (remaining.length <= CHUNK) { chunks.push(remaining); break; }
        const slice = remaining.slice(0, CHUNK);
        const breakAt = Math.max(
          slice.lastIndexOf("\n\n"),
          slice.lastIndexOf("\n"),
        );
        const cut = breakAt > CHUNK * 0.5 ? breakAt : CHUNK;
        chunks.push(remaining.slice(0, cut));
        remaining = remaining.slice(cut).replace(/^\s+/, "");
      }
    }
    const client = openaiClient();
    if (!client) {
      // No AI available — return the whole doc as a single script so the
      // agent can still import something useful.
      res.json({
        scripts: [{
          name: originalName.replace(/\.[^.]+$/, ""),
          content: text,
          category: "general",
        }],
        aiUsed: false,
      });
      return;
    }

    const sysPrompt = `You convert a sales-script document into a JSON list of distinct, ready-to-use call scripts that will be used by a real-time AI call coach.
Rules:
- Identify each separate script, section, or objection response as its own item.
- A "script" is a chunk an agent would read or follow during one call/text scenario (Opening, Discovery, Objection: "I already have coverage", Closing, Voicemail, Follow-up text, etc.).
- USE THE DOCUMENT'S OWN SECTION HEADERS as the script names whenever possible. If the doc says "OPENING SCRIPT" or "Objection: Already Have Insurance" or "Voicemail #2", use that exact wording (cleaned up to Title Case, ≤80 chars) as the script name. Only invent a name if the section truly has no header. Don't reuse names — append " (cont.)" if a header repeats.
- Preserve the ENTIRE original wording inside content VERBATIM. Do NOT summarize, paraphrase, condense, shorten, or omit anything. Every line of the source between one header and the next must end up inside that script's content, in original order, with original line breaks and bullets. Do not include the header line itself inside content (the header becomes the name).
- IMPORTANT — to make the script work with our live AI call coach, REWRITE any literal lead names or details into placeholders the coach will substitute at call time. Use these exact tokens:
    {first_name}, {last_name}, {name}, {phone}, {email}, {address},
    {mortgage_company}, {loan_amount}, {beneficiary}, {beneficiary_relationship},
    {dob}, {age}, {occupation}, {employer}, {coverage}, {premium}, {carrier}.
  Examples: "Hi John" → "Hi {first_name}". "your $250k mortgage with Wells Fargo" → "your {loan_amount} mortgage with {mortgage_company}".
- Pick a category for each from this list: general, fresh_outreach, aged_outreach, auto_reply_system. Use "general" if unsure.
- Output ONLY valid JSON of the form: {"scripts":[{"name":"...","content":"...","category":"general"}]}.
- Aim for 1-15 items. If the document is one cohesive script, return a single item.`;

    type ParsedScript = { name: string; content: string; category?: string };
    let scripts: ParsedScript[] = [];
    try {
      // Run each chunk through the splitter and concatenate results so we
      // never lose the tail of a long doc.
      for (let i = 0; i < chunks.length; i++) {
        const partNote = chunks.length > 1
          ? `\n\n(This is part ${i + 1} of ${chunks.length} of the document. Split only what's in this part.)`
          : "";
        const completion = await client.chat.completions.create({
          model: "gpt-4o-mini",
          temperature: 0.2,
          max_tokens: 16000,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: sysPrompt + partNote },
            { role: "user", content: chunks[i]! },
          ],
        });
        const raw = completion.choices[0]?.message?.content ?? "{}";
        const parsed = JSON.parse(raw) as { scripts?: ParsedScript[] };
        if (Array.isArray(parsed.scripts)) scripts.push(...parsed.scripts);
      }
    } catch (err) {
      req.log.warn({ err }, "AI script split failed — returning single script");
    }

    // Sanitize and provide a fallback if the model returned nothing usable.
    const cleaned = scripts
      .map((s) => ({
        name: String(s.name ?? "").trim().slice(0, 120),
        content: String(s.content ?? "").trim(),
        category:
          s.category && (SCRIPT_CATEGORIES as readonly string[]).includes(s.category)
            ? s.category
            : "general",
      }))
      .filter((s) => s.name && s.content);

    if (cleaned.length === 0) {
      cleaned.push({
        name: originalName.replace(/\.[^.]+$/, ""),
        content: text,
        category: "general",
      });
    }

    res.json({ scripts: cleaned, aiUsed: true });
  } catch (err) {
    req.log.error({ err }, "Failed to parse script doc");
    res.status(500).json({ error: "Failed to parse document" });
  }
});

export default router;
