import { Router } from "express";
import OpenAI from "openai";
import { logger } from "../lib/logger";

const router = Router();

router.post("/ai/map-columns", async (req, res) => {
  const { headers } = req.body as { headers: string[] };

  if (!headers || !Array.isArray(headers) || headers.length === 0) {
    res.status(400).json({ error: "headers array is required" });
    return;
  }

  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];

  if (!baseURL || !apiKey) {
    // Fall back to basic heuristic mapping
    const mappings = headers.map((h) => {
      const lower = h.toLowerCase().replace(/[^a-z]/g, "");
      let field = "unknown";
      if (lower.includes("name") || lower.includes("first") || lower.includes("last") || lower.includes("owner"))
        field = "name";
      else if (lower.includes("phone") || lower.includes("ph") || lower.includes("tel") || lower.includes("mobile") || lower.includes("cell"))
        field = "phone";
      else if (lower.includes("addr") || lower.includes("street") || lower.includes("city") || lower.includes("prop") || lower.includes("location"))
        field = "address";
      else if (lower.includes("mort") || lower.includes("lend") || lower.includes("bank") || lower.includes("company") || lower.includes("servicer"))
        field = "mortgageCompany";
      else if (lower.includes("loan") || lower.includes("amount") || lower.includes("balance") || lower.includes("principal"))
        field = "loanAmount";
      return { header: h, field, confidence: 0.7 };
    });
    res.json({ mappings });
    return;
  }

  try {
    const openai = new OpenAI({ baseURL, apiKey });

    const prompt = `You are a data mapping assistant for a mortgage protection insurance CRM.
Map these spreadsheet column headers to standard fields.

Standard fields:
- name: person's full name (or first/last name combined)
- phone: phone number
- address: property/home address
- mortgageCompany: the lender or mortgage company
- loanAmount: the loan or mortgage amount
- unknown: skip this column

Column headers to map: ${JSON.stringify(headers)}

Return ONLY valid JSON in this exact format:
{"mappings": [{"header": "original header", "field": "standard field", "confidence": 0.9}]}

Map every header. Use "unknown" for anything not relevant.`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    });

    const content = completion.choices[0]?.message?.content ?? "{}";
    const cleaned = content.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    const parsed = JSON.parse(cleaned);

    res.json(parsed);
  } catch (err: any) {
    logger.error({ err }, "AI column mapping failed");

    // Fall back to heuristics
    const mappings = headers.map((h) => {
      const lower = h.toLowerCase().replace(/[^a-z]/g, "");
      let field = "unknown";
      if (lower.includes("name") || lower.includes("first") || lower.includes("last"))
        field = "name";
      else if (lower.includes("phone") || lower.includes("ph") || lower.includes("tel"))
        field = "phone";
      else if (lower.includes("addr") || lower.includes("street"))
        field = "address";
      else if (lower.includes("mort") || lower.includes("lend") || lower.includes("bank"))
        field = "mortgageCompany";
      else if (lower.includes("loan") || lower.includes("amount") || lower.includes("balance"))
        field = "loanAmount";
      return { header: h, field, confidence: 0.6 };
    });
    res.json({ mappings });
  }
});

export default router;
