/**
 * AI helpers for inbound SMS:
 *   - classifyInbound: read a lead's reply, decide intent, draft a response,
 *     and (when the reply picks a time) parse a normalized appointment ISO.
 *
 * Returns a heuristic fallback when the OpenAI integration env vars aren't
 * set so the CRM degrades gracefully instead of silently dropping replies.
 */

import OpenAI from "openai";
import type { Lead } from "@workspace/db";
import type { AiDraftIntent } from "@workspace/db";
import { logger } from "./logger";

export interface ClassifyResult {
  intent: AiDraftIntent;
  draftReply: string;
  /** ISO datetime if the lead specified one, otherwise null. */
  proposedAppointmentAt: string | null;
}

export function openaiClient(): OpenAI | null {
  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];
  if (!baseURL || !apiKey) return null;
  return new OpenAI({ baseURL, apiKey });
}

function heuristic(message: string, lead: Lead): ClassifyResult {
  const m = message.toLowerCase().trim();
  const firstName = (lead.name ?? "").split(/\s+/)[0] ?? "there";
  if (/\b(stop|unsubscribe|remove me|not interested|do not contact|no thanks|don't text)\b/.test(m)) {
    return {
      intent: "not_interested",
      draftReply: `Understood — I'll take you off the list. Sorry to bother you.`,
      proposedAppointmentAt: null,
    };
  }
  if (/\b(yes|sure|ok|okay|sounds good|interested|tell me more|what is this|what's this)\b/.test(m)) {
    return {
      intent: "interested",
      draftReply: `Great, ${firstName}! I help homeowners protect their mortgage if life happens. Would tomorrow at 11am or 2pm work for a quick 10-minute call?`,
      proposedAppointmentAt: null,
    };
  }
  return {
    intent: "other",
    draftReply: `Thanks for getting back to me, ${firstName}. I'll follow up shortly.`,
    proposedAppointmentAt: null,
  };
}

/**
 * Use GPT to classify the lead's inbound text and draft a reply. Falls back
 * to keyword heuristics if OpenAI is not available or the response is bad.
 */
export async function classifyInbound(params: {
  message: string;
  lead: Lead;
  agentName?: string | null;
  /** Recent inbound + outbound history for the same lead, oldest first. */
  history?: { role: "agent" | "lead"; text: string; at: Date | string }[];
}): Promise<ClassifyResult> {
  const client = openaiClient();
  if (!client) return heuristic(params.message, params.lead);

  const today = new Date();
  const tz = process.env["AGENT_TIMEZONE"] || "America/New_York";

  const historyBlock =
    params.history && params.history.length
      ? params.history
          .slice(-10)
          .map((h) => `${h.role === "lead" ? "LEAD" : "AGENT"}: ${h.text}`)
          .join("\n")
      : "(no prior messages)";

  const system = `You are an SMS auto-responder for a mortgage protection insurance agent named ${params.agentName ?? "the agent"}.
Today is ${today.toISOString()}. Agent timezone: ${tz}.

Classify the lead's most recent reply into one of these intents:
- "interested": positive response, wants more info, asking what this is about
- "not_interested": stop / unsubscribe / not now / wrong number
- "asking_question": specific question that requires the agent's judgment to answer
- "picked_time": lead names a specific date/time for an appointment
- "other": ambiguous / unclear

Draft a short SMS reply (1-3 sentences, plain text, no emojis) appropriate for the intent.
- If interested with no time picked: propose 2 short time options in the next 2 business days during business hours.
- If picked_time: confirm the time you parsed and ask for any address or virtual meeting preference.
- If not_interested: acknowledge politely and stop.
- If asking_question: write a draft answer the AGENT will review before sending.

When intent is "picked_time", also output a "proposedAppointmentAt" ISO 8601 datetime string in the agent's timezone (with offset). Use the closest plausible interpretation. If you can't parse a precise time, set intent to "interested" and leave proposedAppointmentAt null.

Output ONLY a single JSON object, no markdown, in this exact shape:
{"intent":"...", "draftReply":"...", "proposedAppointmentAt": "ISO string or null"}`;

  const user = `LEAD CONTEXT:
- Name: ${params.lead.name}
- Phone: ${params.lead.phone}
- Mortgage company: ${params.lead.mortgageCompany || "unknown"}
- Loan amount: ${params.lead.loanAmount || "unknown"}
- Pipeline stage: ${params.lead.stage}

RECENT CONVERSATION (oldest first):
${historyBlock}

LATEST REPLY FROM LEAD:
"${params.message}"`;

  try {
    const completion = await client.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 400,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
    });

    const content = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(content) as {
      intent?: string;
      draftReply?: string;
      proposedAppointmentAt?: string | null;
    };
    const intent: AiDraftIntent =
      parsed.intent === "interested" ||
      parsed.intent === "not_interested" ||
      parsed.intent === "asking_question" ||
      parsed.intent === "picked_time" ||
      parsed.intent === "other"
        ? parsed.intent
        : "other";
    const draftReply = (parsed.draftReply ?? "").trim() || heuristic(params.message, params.lead).draftReply;
    let proposedAppointmentAt: string | null = null;
    if (intent === "picked_time" && parsed.proposedAppointmentAt) {
      const t = new Date(parsed.proposedAppointmentAt);
      if (!Number.isNaN(t.getTime())) proposedAppointmentAt = t.toISOString();
    }
    return { intent, draftReply, proposedAppointmentAt };
  } catch (err) {
    logger.warn({ err }, "classifyInbound: OpenAI failed — falling back to heuristic");
    return heuristic(params.message, params.lead);
  }
}

/**
 * Draft the FIRST outbound text to a brand-new lead. No inbound message
 * exists yet, so we generate from the lead's profile alone. Used by the
 * "Reply with AI" button on the composer when the thread is empty and by
 * the bulk "Send first AI text to new leads" action.
 */
export async function draftFirstTouch(params: {
  lead: Lead;
  agentName?: string | null;
}): Promise<string> {
  const firstName = (params.lead.name ?? "").split(/\s+/)[0] ?? "there";
  const fallback = `Hi ${firstName}, this is ${params.agentName ?? "your agent"} — I help homeowners protect their mortgage if life happens (job loss, illness, death). Got 10 minutes this week for a quick call to see if it's a fit?`;

  const client = openaiClient();
  if (!client) return fallback;

  const system = `You are an SMS drafting assistant for a mortgage protection insurance agent named ${params.agentName ?? "the agent"}. Write the FIRST text the agent will send to a brand-new lead who just came in.

Rules:
- 1-2 sentences, conversational, plain text, no emojis, no markdown
- Open with the lead's first name
- Briefly identify the agent and what mortgage protection is (covers the mortgage if life happens)
- End with a soft ask for a quick 10-minute call
- Do NOT include placeholders like {name} — use the actual first name

Output ONLY the SMS body, nothing else.`;

  const user = `LEAD:
- Name: ${params.lead.name}
- Mortgage company: ${params.lead.mortgageCompany || "unknown"}
- Loan amount: ${params.lead.loanAmount || "unknown"}
- Address: ${params.lead.address || "unknown"}`;

  try {
    const completion = await client.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 200,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    const text = (completion.choices[0]?.message?.content ?? "").trim();
    return text || fallback;
  } catch (err) {
    logger.warn({ err }, "draftFirstTouch: OpenAI failed — falling back");
    return fallback;
  }
}
