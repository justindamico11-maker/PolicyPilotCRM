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

/**
 * Some lead sheets (e.g. county-organised lists) have banner rows scattered
 * throughout: a county/city name in column A with all other cells empty.
 * They also repeat the header row after each county section.
 *
 * This helper:
 *  1. Skips leading banner rows to find the FIRST real header row
 *     (defined as a row with ≥4 non-empty cells).
 *  2. Filters data rows to exclude:
 *     - Section-divider rows (fewer than 2 non-empty cells)
 *     - Rows that exactly duplicate the header (repeated section headers)
 *  3. Combines split address columns (Address / City / State / Zip) into one
 *     "Full Address" column so the import mapper can pick it up cleanly.
 */
function normaliseSheet(allRows: string[][]): {
  headers: string[];
  rows: string[][];
  total: number;
} | { error: string } {
  // ── 1. Find the real header row ─────────────────────────────────────────
  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(allRows.length, 15); i++) {
    const nonEmpty = allRows[i].filter(c => c.trim()).length;
    if (nonEmpty >= 4) {
      headerRowIndex = i;
      break;
    }
  }
  if (headerRowIndex === -1) {
    return { error: "Could not find column headers in the sheet. Make sure the sheet has at least 4 header columns." };
  }

  const headers = allRows[headerRowIndex].map(h => h.trim());
  const headerFingerprint = headers.join("\x00"); // fast equality check

  // ── 2. Filter data rows ─────────────────────────────────────────────────
  const dataRows = allRows
    .slice(headerRowIndex + 1)
    .filter(row => {
      const nonEmpty = row.filter(c => c.trim()).length;
      // Drop section-divider rows (county/city banners with mostly empty cells)
      if (nonEmpty < 2) return false;
      // Drop repeated header rows (appear after each county section)
      if (row.map(c => c.trim()).join("\x00") === headerFingerprint) return false;
      return true;
    });

  // ── 3. Combine split address columns ────────────────────────────────────
  // Detect common split pattern: a street-address column + separate City/State/Zip
  const addrIdx = headers.findIndex(h =>
    /address/i.test(h) && !/city|state|zip|mail|email/i.test(h)
  );
  const cityIdx  = headers.findIndex(h => /^city$/i.test(h.trim()));
  const stateIdx = headers.findIndex(h => /^state$/i.test(h.trim()));
  const zipIdx   = headers.findIndex(h => /^zip/i.test(h.trim()));

  const hasSplitAddress = addrIdx !== -1 && (cityIdx !== -1 || stateIdx !== -1 || zipIdx !== -1);

  if (hasSplitAddress) {
    // Columns to absorb into the address column (remove from output)
    const absorb = new Set([cityIdx, stateIdx, zipIdx].filter(i => i !== -1));

    // Rename the address column and remove the absorbed columns
    const newHeaders: string[] = [];
    const addrNewIdx = addrIdx - [...absorb].filter(i => i < addrIdx).length;
    headers.forEach((h, i) => {
      if (!absorb.has(i)) newHeaders.push(i === addrIdx ? "Full Address" : h);
    });

    const newRows = dataRows.map(row => {
      const street = (row[addrIdx] ?? "").trim();
      const city   = cityIdx  !== -1 ? (row[cityIdx]  ?? "").trim() : "";
      const state  = stateIdx !== -1 ? (row[stateIdx] ?? "").trim() : "";
      const zip    = zipIdx   !== -1 ? (row[zipIdx]   ?? "").trim() : "";
      const full   = [street, city, state, zip].filter(Boolean).join(", ");

      const newRow: string[] = [];
      row.forEach((cell, i) => {
        if (!absorb.has(i)) newRow.push(i === addrIdx ? full : cell);
      });
      // Pad short rows so indices stay consistent
      while (newRow.length < newHeaders.length) newRow.push("");
      return newRow;
    });

    return { headers: newHeaders, rows: newRows.slice(0, 500), total: newRows.length };
  }

  return { headers, rows: dataRows.slice(0, 500), total: dataRows.length };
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

    const result = normaliseSheet(allRows);
    if ("error" in result) {
      res.status(400).json({ error: result.error });
      return;
    }

    const { headers, rows, total } = result;
    if (rows.length === 0) {
      res.status(400).json({ error: "No valid data rows found after filtering section headers." });
      return;
    }

    res.json({ headers, rows, total });
  } catch (err) {
    logger.error({ err }, "Failed to fetch Google Sheet");
    res.status(500).json({ error: "Failed to fetch the Google Sheet. Check the URL and try again." });
  }
});

export default router;
