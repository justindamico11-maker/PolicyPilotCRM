import { Router } from "express";
import { logger } from "../lib/logger";

const router = Router();

function extractSheetId(url: string): { sheetId: string; gid: string | null } | null {
  try {
    const u = new URL(url);
    if (!u.hostname.includes("google.com")) return null;
    const match = u.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!match) return null;
    const sheetId = match[1];
    const gidMatch = u.hash.match(/gid=(\d+)/);
    const gidParam = u.searchParams.get("gid");
    const gid = gidMatch?.[1] ?? gidParam ?? null;
    return { sheetId, gid };
  } catch {
    return null;
  }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    const cols: string[] = [];
    let cur = "";
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') { cur += '"'; i++; }
        else inQuote = !inQuote;
      } else if (ch === "," && !inQuote) {
        cols.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    rows.push(cols);
  }
  return rows;
}

router.post("/import/sheets", async (req, res) => {
  try {
    const { url } = req.body as { url?: string };
    if (!url?.trim()) {
      res.status(400).json({ error: "url is required" });
      return;
    }

    const parsed = extractSheetId(url.trim());
    if (!parsed) {
      res.status(400).json({ error: "Invalid Google Sheets URL. Make sure it's a link to a Google Sheet." });
      return;
    }

    const { sheetId, gid } = parsed;
    const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gid ? `&gid=${gid}` : ""}`;

    logger.info({ sheetId, gid }, "Fetching Google Sheet");

    const response = await fetch(exportUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 MortgageShield-CRM/1.0",
        "Accept": "text/csv,text/plain,*/*",
      },
      redirect: "follow",
    });

    if (!response.ok) {
      if (response.status === 403 || response.status === 401) {
        res.status(400).json({
          error: "The sheet is private. Please set sharing to 'Anyone with the link can view' first.",
        });
        return;
      }
      res.status(400).json({ error: `Failed to fetch sheet: HTTP ${response.status}` });
      return;
    }

    const text = await response.text();
    if (!text.trim()) {
      res.status(400).json({ error: "The sheet appears to be empty." });
      return;
    }

    const allRows = parseCsv(text);
    if (allRows.length < 2) {
      res.status(400).json({ error: "Sheet must have at least a header row and one data row." });
      return;
    }

    const headers = allRows[0];
    const rows = allRows.slice(1, 501); // max 500 rows

    res.json({ headers, rows, total: allRows.length - 1 });
  } catch (err) {
    logger.error({ err }, "Failed to fetch Google Sheet");
    res.status(500).json({ error: "Failed to fetch the Google Sheet. Check the URL and try again." });
  }
});

export default router;
