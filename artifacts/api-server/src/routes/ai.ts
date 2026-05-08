import { Router } from "express";
import OpenAI from "openai";
import { logger } from "../lib/logger";

const router = Router();

function heuristicMap(headers: string[], confidence: number) {
  return headers.map((h) => {
    const lower = h.toLowerCase().replace(/[^a-z]/g, "");
    let field = "unknown";
    // Order matters: more specific patterns first.
    if (lower.includes("firstname") || lower === "first" || lower === "fname")
      field = "firstName";
    else if (lower.includes("lastname") || lower === "last" || lower === "lname" || lower === "surname")
      field = "lastName";
    else if (lower.includes("annualpremium") || lower.includes("annualprem") || lower === "ap" || lower === "premium" || (lower.includes("premium") && !lower.includes("monthly")))
      field = "annualPremium";
    else if (lower.includes("applicationdate") || lower.includes("appdate") || lower.includes("appsubmit") || lower.includes("dateapplied"))
      field = "applicationDate";
    else if (lower.includes("note") || lower.includes("comment") || lower.includes("memo") || lower.includes("remark"))
      field = "notes";
    else if (lower === "age" || lower.includes("ageofclient") || lower.includes("clientage") || lower.includes("ageattime"))
      field = "age";
    else if (lower.includes("name") || lower.includes("owner"))
      field = "name";
    else if (lower.includes("phone") || lower === "ph" || lower.includes("tel") || lower.includes("mobile") || lower.includes("cell"))
      field = "phone";
    else if (lower.includes("addr") || lower.includes("street") || lower.includes("city") || lower.includes("prop") || lower.includes("location"))
      field = "address";
    else if (lower === "state" || lower.includes("statename") || lower.includes("stateabbr"))
      field = "state";
    else if (lower.includes("carrier") || lower.includes("insurer") || lower.includes("company"))
      field = "carrier";
    else if (lower.includes("product") || lower.includes("policytype") || lower.includes("plantype") || lower === "plan")
      field = "productType";
    else if (lower.includes("mort") || lower.includes("lend") || lower.includes("bank") || lower.includes("servicer"))
      field = "mortgageCompany";
    else if (lower.includes("loan") || lower.includes("balance") || lower.includes("principal"))
      field = "loanAmount";
    return { header: h, field, confidence };
  });
}

router.post("/ai/map-columns", async (req, res) => {
  const { headers } = req.body as { headers: string[] };

  if (!headers || !Array.isArray(headers) || headers.length === 0) {
    res.status(400).json({ error: "headers array is required" });
    return;
  }

  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];

  if (!baseURL || !apiKey) {
    res.json({ mappings: heuristicMap(headers, 0.7) });
    return;
  }

  try {
    const openai = new OpenAI({ baseURL, apiKey });

    const prompt = `You are a data mapping assistant for a mortgage protection / life insurance CRM.
Map these spreadsheet column headers to standard fields.

Standard fields:
- name: person's full name (use this only when first and last appear together in one column)
- firstName: first name only (will be combined with lastName)
- lastName: last name / surname only (will be combined with firstName)
- phone: phone number
- address: property / home / street address
- state: US state (will be appended to address)
- mortgageCompany: the mortgage lender / bank / servicer
- loanAmount: the mortgage loan or principal balance
- carrier: the insurance carrier or company that wrote the policy (e.g. "Mutual of Omaha")
- productType: the insurance product, plan, or policy type (e.g. "IUL", "Term 20", "Whole Life")
- annualPremium: the annual premium amount the customer pays (e.g. "$723.00")
- applicationDate: the date the insurance application was submitted or issued
- notes: free-text notes, comments, memos, or remarks about the lead/sale
- age: the customer's age (at the time of the application, if specified)
- unknown: skip this column

Column headers to map: ${JSON.stringify(headers)}

Return ONLY valid JSON in this exact format:
{"mappings": [{"header": "original header", "field": "standard field", "confidence": 0.9}]}

Map every header. Use "unknown" for anything not relevant. Multiple columns CAN map to the same field (e.g. two notes columns both → notes; first + last name columns map separately).`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    });

    const content = completion.choices[0]?.message?.content ?? "{}";
    const cleaned = content.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    const parsed = JSON.parse(cleaned) as { mappings: { header: string; field: string; confidence: number }[] };

    res.json(parsed);
  } catch (err: unknown) {
    logger.error({ err }, "AI column mapping failed — falling back to heuristics");
    res.json({ mappings: heuristicMap(headers, 0.6) });
  }
});

export default router;
