import { Router } from "express";
import OpenAI from "openai";
import { logger } from "../lib/logger";

const router = Router();

type Mapping = { header: string; field: string; confidence: number };

// ─── Header-based heuristic ────────────────────────────────────────────────────
function fieldFromHeader(h: string): string {
  const lower = h.toLowerCase().replace(/[^a-z]/g, "");
  if (!lower) return "unknown";
  // Order matters: more specific patterns first.
  if (lower.includes("firstname") || lower === "first" || lower === "fname") return "firstName";
  if (lower.includes("lastname") || lower === "last" || lower === "lname" || lower === "surname") return "lastName";
  if (lower.includes("annualpremium") || lower.includes("annualprem") || lower === "ap" || lower === "premium" || (lower.includes("premium") && !lower.includes("monthly"))) return "annualPremium";
  if (lower.includes("applicationdate") || lower.includes("appdate") || lower.includes("appsubmit") || lower.includes("dateapplied")) return "applicationDate";
  if (lower.includes("note") || lower.includes("comment") || lower.includes("memo") || lower.includes("remark")) return "notes";
  if (lower === "age" || lower.includes("ageofclient") || lower.includes("clientage") || lower.includes("ageattime")) return "age";
  if (lower.includes("name") || lower.includes("owner")) return "name";
  if (lower.includes("phone") || lower === "ph" || lower.includes("tel") || lower.includes("mobile") || lower.includes("cell")) return "phone";
  if (lower.includes("addr") || lower.includes("street") || lower.includes("city") || lower.includes("prop") || lower.includes("location")) return "address";
  if (lower === "state" || lower.includes("statename") || lower.includes("stateabbr")) return "state";
  if (lower.includes("carrier") || lower.includes("insurer") || lower.includes("company")) return "carrier";
  if (lower.includes("product") || lower.includes("policytype") || lower.includes("plantype") || lower === "plan") return "productType";
  if (lower.includes("mort") || lower.includes("lend") || lower.includes("bank") || lower.includes("servicer")) return "mortgageCompany";
  if (lower.includes("loan") || lower.includes("balance") || lower.includes("principal")) return "loanAmount";
  return "unknown";
}

// ─── Value-based heuristic (used as fallback when header is opaque) ────────────
const US_STATE_ABBRS = new Set([
  "AL","AK","AZ","AR","CA","CO","CT","DC","DE","FL","GA","HI","IA","ID","IL","IN",
  "KS","KY","LA","MA","MD","ME","MI","MN","MO","MS","MT","NC","ND","NE","NH","NJ",
  "NM","NV","NY","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VA","VT","WA","WI","WV","WY",
]);

const US_STATE_NAMES = new Set([
  "alabama","alaska","arizona","arkansas","california","colorado","connecticut","delaware",
  "florida","georgia","hawaii","idaho","illinois","indiana","iowa","kansas","kentucky",
  "louisiana","maine","maryland","massachusetts","michigan","minnesota","mississippi",
  "missouri","montana","nebraska","nevada","newhampshire","newjersey","newmexico","newyork",
  "northcarolina","northdakota","ohio","oklahoma","oregon","pennsylvania","rhodeisland",
  "southcarolina","southdakota","tennessee","texas","utah","vermont","virginia","washington",
  "westvirginia","wisconsin","wyoming","districtofcolumbia",
]);

// Common life/mortgage-protection carriers we expect to see
const CARRIER_KEYWORDS = [
  "mutual of omaha","americo","gerber","transamerica","prudential","aig","metlife",
  "globe life","foresters","sbli","ladder","banner","haven","john hancock","nassau",
  "national life","north american","columbus life","f&g","f and g","american general",
  "primerica","new york life","mass mutual","massmutual","lincoln","pacific life",
  "principal","protective","united home life","cincinnati life","baltimore life",
];

// Insurance product / plan type keywords
const PRODUCT_KEYWORDS = [
  "iul","iule","term","whole","wl","ul","cbo","gul","fex","final expense",
  "annuity","accidental","critical","medsupp","medicare","disability",
  "perm","permanent","convertible",
];

function looksLikePhone(v: string): boolean {
  // 10+ digits, optional separators
  const digits = v.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

function looksLikeMoney(v: string): boolean {
  // $1,234.56  or  1234  or  $1234.00
  return /^\$?\s*[\d,]+(\.\d{1,2})?\s*(?:\/yr|\/mo|annually|monthly)?$/i.test(v.trim());
}

function looksLikeDate(v: string): boolean {
  const s = v.trim();
  if (!s) return false;
  // ISO, US slash, "January 2nd, 2025", "Jan 2 2025", etc.
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) return true;
  if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(s)) return true;
  if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(s) && /\d{4}/.test(s)) return true;
  return false;
}

function looksLikeAge(v: string): boolean {
  const n = parseInt(v.replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(n) && n >= 18 && n <= 100 && !/[a-z]/i.test(v);
}

function looksLikeStateValue(v: string): boolean {
  const trimmed = v.trim();
  if (trimmed.length === 2 && US_STATE_ABBRS.has(trimmed.toUpperCase())) return true;
  const norm = trimmed.toLowerCase().replace(/\s/g, "");
  return US_STATE_NAMES.has(norm);
}

function looksLikeCarrier(v: string): boolean {
  const lower = v.toLowerCase();
  return CARRIER_KEYWORDS.some(k => lower.includes(k));
}

function looksLikeProduct(v: string): boolean {
  const lower = v.toLowerCase();
  return PRODUCT_KEYWORDS.some(k => new RegExp(`\\b${k}\\b`, "i").test(lower));
}

function looksLikePersonName(v: string): boolean {
  const s = v.trim();
  if (!s || s.length > 60) return false;
  // 1-4 words, mostly letters, maybe hyphen/apostrophe; no digits, no $.
  if (/[\d$@]/.test(s)) return false;
  const words = s.split(/\s+/);
  if (words.length < 1 || words.length > 4) return false;
  return words.every(w => /^[A-Za-z][A-Za-z'\-\.]*$/.test(w));
}

/** Inspect 1-5 sample values for a column and guess the field. */
function fieldFromSamples(samples: string[]): { field: string; confidence: number } {
  const clean = samples.map(s => (s ?? "").toString().trim()).filter(Boolean);
  if (clean.length === 0) return { field: "unknown", confidence: 0 };

  const score = (pred: (v: string) => boolean) =>
    clean.filter(pred).length / clean.length;

  // Pick whichever signal hits the most rows (≥60% match).
  const candidates: Array<{ field: string; ratio: number }> = [
    { field: "phone",          ratio: score(looksLikePhone) },
    { field: "annualPremium",  ratio: score(looksLikeMoney) },
    { field: "applicationDate",ratio: score(looksLikeDate) },
    { field: "state",          ratio: score(looksLikeStateValue) },
    { field: "carrier",        ratio: score(looksLikeCarrier) },
    { field: "productType",    ratio: score(looksLikeProduct) },
    { field: "age",            ratio: score(looksLikeAge) },
  ];
  candidates.sort((a, b) => b.ratio - a.ratio);
  const top = candidates[0];
  if (top.ratio >= 0.6) return { field: top.field, confidence: 0.55 + top.ratio * 0.3 };

  // Person name is checked separately — many other fields also satisfy
  // "looks like words" so we only fall back to `name` if nothing else fits.
  const nameRatio = score(looksLikePersonName);
  if (nameRatio >= 0.8) return { field: "name", confidence: 0.6 };

  return { field: "unknown", confidence: 0 };
}

function heuristicMap(headers: string[], samples: string[][] = []): Mapping[] {
  return headers.map((h, i) => {
    const headerField = fieldFromHeader(h);
    if (headerField !== "unknown") {
      return { header: h, field: headerField, confidence: 0.8 };
    }
    // Header didn't tell us anything — peek at the values.
    const cellSamples = samples[i] ?? [];
    const valueGuess = fieldFromSamples(cellSamples);
    return { header: h, field: valueGuess.field, confidence: valueGuess.confidence };
  });
}

router.post("/ai/map-columns", async (req, res) => {
  const { headers, samples } = req.body as {
    headers: string[];
    /** Optional 2-D array of sample cell values, parallel to `headers`. */
    samples?: string[][];
  };

  if (!headers || !Array.isArray(headers) || headers.length === 0) {
    res.status(400).json({ error: "headers array is required" });
    return;
  }

  const safeSamples: string[][] = Array.isArray(samples)
    ? headers.map((_, i) => (samples[i] ?? []).slice(0, 5).map(String))
    : [];

  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  const apiKey  = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];

  if (!baseURL || !apiKey) {
    res.json({ mappings: heuristicMap(headers, safeSamples) });
    return;
  }

  try {
    const openai = new OpenAI({ baseURL, apiKey });

    // Build a compact "header → sample values" view so GPT can use BOTH signals.
    const columnPreview = headers.map((h, i) => ({
      header: h,
      samples: safeSamples[i] ?? [],
    }));

    const prompt = `You are a data mapping assistant for a mortgage protection / life insurance CRM.
Map each spreadsheet column to one of the standard fields below. Use BOTH the
column header AND the sample values to make your decision — sample values are
often the strongest signal when the header is short, ambiguous, or missing
(e.g. a column titled "s" containing "MOO IULE" / "AMERICO IULE" is clearly a
productType, not unknown).

Standard fields:
- name: person's full name (use only when first AND last appear together in one column)
- firstName: first name only (will be combined with lastName)
- lastName: last name / surname only
- phone: phone number — values look like "734-776-2012" or "(614) 318-3707"
- address: property / home / street address
- state: US state — values are 2-letter abbreviations ("MI", "OH") or full state names
- mortgageCompany: the mortgage lender / bank / servicer
- loanAmount: the mortgage loan or principal balance
- carrier: the insurance carrier or company that wrote the policy — values like "Mutual of Omaha", "Americo", "Transamerica"
- productType: the insurance product, plan, or policy type — values like "IUL", "MOO IULE", "AMERICO IULE", "Term 20", "Whole Life", "Final Expense"
- annualPremium: the annual premium amount the customer pays — values like "$723.00", "$1,014.00"
- applicationDate: the date the insurance application was submitted or issued — values like "January 2nd, 2025", "01/02/2025"
- notes: free-text notes, comments, memos, or remarks about the lead/sale
- age: the customer's age (at the time of the application, if specified) — small number 18-100
- unknown: skip this column (use sparingly; prefer guessing from sample values when possible)

Columns to map (header + up to 5 sample values per column):
${JSON.stringify(columnPreview, null, 2)}

Return ONLY valid JSON in this exact format:
{"mappings": [{"header": "original header", "field": "standard field", "confidence": 0.9}]}

Map every header. Multiple columns CAN map to the same field (e.g. two notes columns both → notes; first + last name columns map separately). Use "unknown" only when neither the header nor the sample values give any signal.`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    });

    const content = completion.choices[0]?.message?.content ?? "{}";
    const cleaned = content.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    const parsed = JSON.parse(cleaned) as { mappings: Mapping[] };

    // Local heuristic ALWAYS wins over GPT when it produces a confident
    // match. GPT-4o-mini frequently confuses "Company" (insurance carrier)
    // with mortgageCompany, or guesses Notes for the product-code column.
    // Our header heuristic is deterministic and tuned to this domain, so
    // we trust it first and only fall back to GPT for headers it can't
    // classify. Same for the value-based heuristic.
    const mappings: Mapping[] = headers.map((h, i) => {
      const headerField = fieldFromHeader(h);
      if (headerField !== "unknown") {
        return { header: h, field: headerField, confidence: 0.9 };
      }
      const gptGuess = parsed.mappings[i];
      if (gptGuess && gptGuess.field && gptGuess.field !== "unknown") {
        return { header: h, field: gptGuess.field, confidence: gptGuess.confidence ?? 0.7 };
      }
      const valueGuess = fieldFromSamples(safeSamples[i] ?? []);
      if (valueGuess.field !== "unknown") {
        return { header: h, field: valueGuess.field, confidence: valueGuess.confidence };
      }
      return { header: h, field: "unknown", confidence: 0 };
    });

    res.json({ mappings });
  } catch (err: unknown) {
    logger.error({ err }, "AI column mapping failed — falling back to heuristics");
    res.json({ mappings: heuristicMap(headers, safeSamples) });
  }
});

export default router;
