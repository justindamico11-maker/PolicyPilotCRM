/**
 * Live Call Coach — orchestrator for one active phone call.
 *
 * Owns:
 *   - The rolling transcript (per speaker)
 *   - μ-law audio buffers per track (agent / lead)
 *   - SSE client subscribers (browser pushing live updates)
 *   - Scheduled STT flushes (every ~3s of audio per track)
 *   - Scheduled AI coach calls (every ~8s of new transcript)
 *
 * One CallCoach instance is created per call_session. Looked up by sessionId
 * (from API/SSE) and by streamSid (from Twilio Media Stream WebSocket).
 */

import type { Response } from "express";
import OpenAI, { toFile } from "openai";
import { db, callSessions, leads, callScripts } from "@workspace/db";
import { eq } from "drizzle-orm";
import { mulawToPcm16, buildWav } from "./audio";
import { logger } from "./logger";

type Speaker = "agent" | "lead";
type TranscriptLine = { speaker: Speaker; text: string; at: number };

const STT_FLUSH_MS = 3000;
const COACH_INTERVAL_MS = 8000;
const MAX_TRANSCRIPT_LINES = 400;

function openaiClient(): OpenAI | null {
  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];
  if (!baseURL || !apiKey) return null;
  return new OpenAI({ baseURL, apiKey });
}

/** Build a rich, multi-section context string from the lead's CRM profile.
 *  The AI uses this to personalize every coaching suggestion. */
function buildLeadContext(lead: typeof leads.$inferSelect): string {
  const sections: string[] = [];
  const fmt = (label: string, val: string | null | undefined) =>
    val && String(val).trim() ? `  - ${label}: ${val}` : null;
  const collect = (title: string, lines: (string | null)[]) => {
    const ok = lines.filter((l): l is string => Boolean(l));
    if (ok.length > 0) sections.push(`${title}\n${ok.join("\n")}`);
  };

  collect("CONTACT", [
    fmt("Name", lead.name),
    fmt("Phone", lead.phone),
    fmt("Secondary phone", lead.secondaryPhone),
    fmt("Email", lead.email),
    fmt("Address", lead.address),
    fmt("Pipeline stage", lead.stage),
  ]);
  collect("DEMOGRAPHICS", [
    fmt("Date of birth", lead.dateOfBirth),
    fmt("Gender", lead.gender),
    fmt("Marital status", lead.maritalStatus),
    fmt("Occupation", lead.occupation),
    fmt("Employer", lead.employer),
    fmt("Annual income", lead.annualIncome),
  ]);
  collect("MORTGAGE", [
    fmt("Mortgage company", lead.mortgageCompany),
    fmt("Loan amount", lead.loanAmount),
  ]);
  collect("BENEFICIARY", [
    fmt("Name", lead.beneficiaryName),
    fmt("Relationship", lead.beneficiaryRelationship),
    fmt("Date of birth", lead.beneficiaryDob),
  ]);
  collect("EXISTING POLICY", [
    fmt("Carrier", lead.carrier),
    fmt("Product type", lead.productType),
    fmt("Coverage amount", lead.coverageAmount),
    fmt("Premium", lead.premiumAmount),
    fmt("Premium frequency", lead.premiumFrequency),
    fmt("Policy number", lead.policyNumber),
    fmt("Effective date", lead.effectiveDate),
    fmt("Expiration date", lead.expirationDate),
  ]);
  collect("HEALTH", [
    fmt("Height", lead.height),
    fmt("Weight", lead.weight),
    fmt("Tobacco use", lead.tobaccoUse),
    fmt("Medical conditions", lead.medicalConditions),
    fmt("Medications", lead.medications),
    fmt("Prior surgeries", lead.priorSurgeries),
    fmt("Family medical history", lead.familyMedicalHistory),
    fmt("Doctor", lead.doctorName),
    fmt("Last physical", lead.lastPhysicalDate),
  ]);
  if (lead.notes && lead.notes.trim()) {
    sections.push(`AGENT NOTES\n${lead.notes.trim()}`);
  }
  return sections.length > 0 ? sections.join("\n\n") : `Lead: ${lead.name} (${lead.phone})`;
}

class CallCoach {
  sessionId: string;
  leadId: string;
  userId: string;
  scriptId: string | null;
  streamSid = "";
  ended = false;

  scriptContent = "";
  leadContext = "";

  transcript: TranscriptLine[] = [];
  suggestions: { text: string; at: number }[] = [];

  private bufAgent: Buffer[] = [];
  private bufLead: Buffer[] = [];
  private sttTimer: NodeJS.Timeout | null = null;
  private coachTimer: NodeJS.Timeout | null = null;
  private subscribers = new Set<Response>();
  private lastCoachAt = 0;
  private transcriptDirty = false;

  constructor(opts: { sessionId: string; leadId: string; userId: string; scriptId: string | null }) {
    this.sessionId = opts.sessionId;
    this.leadId = opts.leadId;
    this.userId = opts.userId;
    this.scriptId = opts.scriptId;
  }

  async hydrate() {
    const [lead] = await db.select().from(leads).where(eq(leads.id, this.leadId));
    if (lead) this.leadContext = buildLeadContext(lead);
    if (this.scriptId) {
      const [s] = await db.select().from(callScripts).where(eq(callScripts.id, this.scriptId));
      if (s) this.scriptContent = s.content;
    }
  }

  start() {
    if (this.sttTimer || this.coachTimer) return;
    this.sttTimer = setInterval(() => {
      void this.flushSttBuffers();
    }, STT_FLUSH_MS);
    this.coachTimer = setInterval(() => {
      void this.maybeRunCoach();
    }, COACH_INTERVAL_MS);
  }

  attachStream(streamSid: string) {
    this.streamSid = streamSid;
    streamRegistry.set(streamSid, this);
    void db
      .update(callSessions)
      .set({ streamSid })
      .where(eq(callSessions.id, this.sessionId))
      .catch((err) => logger.warn({ err }, "Failed to persist streamSid"));
    this.start();
    this.broadcast({ type: "info", message: "Live transcription connected" });
  }

  ingestAudio(track: "inbound" | "outbound", payloadB64: string) {
    if (this.ended) return;
    const mulaw = Buffer.from(payloadB64, "base64");
    if (track === "inbound") this.bufAgent.push(mulaw);
    else this.bufLead.push(mulaw);
  }

  private async flushSttBuffers() {
    if (this.ended) return;
    // Stamp capture time NOW (not after the LLM finishes) so transcript
    // ordering reflects when audio was actually heard.
    const capturedAt = Date.now();
    const tasks: Promise<void>[] = [];
    if (this.bufAgent.length > 0) {
      const buf = Buffer.concat(this.bufAgent);
      this.bufAgent = [];
      tasks.push(this.transcribeAndAppend(buf, "agent", capturedAt));
    }
    if (this.bufLead.length > 0) {
      const buf = Buffer.concat(this.bufLead);
      this.bufLead = [];
      tasks.push(this.transcribeAndAppend(buf, "lead", capturedAt));
    }
    await Promise.allSettled(tasks);
  }

  private async transcribeAndAppend(mulaw: Buffer, speaker: Speaker, capturedAt: number) {
    // Skip very short / silent buffers (less than ~0.5s of audio at 8 kHz)
    if (mulaw.length < 4000) return;
    const openai = openaiClient();
    if (!openai) return;
    try {
      const pcm = mulawToPcm16(mulaw);
      const wav = buildWav(pcm, 8000);
      // toFile() handles Buffer/Uint8Array → upload-friendly file across Node + edge runtimes.
      const file = await toFile(wav, `${speaker}.wav`, { type: "audio/wav" });
      const result = await openai.audio.transcriptions.create({
        file,
        model: "gpt-4o-mini-transcribe",
        response_format: "json",
      });
      const text = (result.text ?? "").trim();
      if (text && text.length > 1) this.appendTranscript(speaker, text, capturedAt);
    } catch (err) {
      logger.warn({ err, speaker, sessionId: this.sessionId }, "Transcription chunk failed");
    }
  }

  private appendTranscript(speaker: Speaker, text: string, at: number) {
    const line: TranscriptLine = { speaker, text, at };
    // Insert in chronological order (capture time) — STT calls may resolve out of order.
    let i = this.transcript.length;
    while (i > 0 && this.transcript[i - 1]!.at > at) i--;
    this.transcript.splice(i, 0, line);
    if (this.transcript.length > MAX_TRANSCRIPT_LINES) {
      this.transcript = this.transcript.slice(-MAX_TRANSCRIPT_LINES);
    }
    this.transcriptDirty = true;
    this.broadcast({ type: "transcript", line });
    this.persistTranscript();
  }

  private async maybeRunCoach() {
    if (this.ended || !this.transcriptDirty) return;
    if (Date.now() - this.lastCoachAt < COACH_INTERVAL_MS - 500) return;
    if (this.transcript.length === 0) return;
    this.transcriptDirty = false;
    this.lastCoachAt = Date.now();

    const openai = openaiClient();
    if (!openai) return;

    try {
      const recent = this.transcript.slice(-30)
        .map((l) => `${l.speaker.toUpperCase()}: ${l.text}`)
        .join("\n");
      const system = `You are a real-time sales-call coach for a mortgage protection / life insurance agent.\n`
        + `Listen to the live conversation, compare it with the agent's script, AND personalize every suggestion using the lead's profile (name, family, mortgage, health, existing policy, beneficiary, agent notes).\n`
        + `Respond with ONE short, actionable suggestion the agent can say or do RIGHT NOW.\n`
        + `Rules:\n`
        + `- Max 2 sentences, ~25 words.\n`
        + `- Reference the lead by first name and use specific facts from their profile when relevant (e.g. "Ask about her son Jacob — he's listed as beneficiary").\n`
        + `- If the lead raises an objection, give a tailored one-line rebuttal grounded in their situation.\n`
        + `- If the agent is on track, give the next script step.\n`
        + `- Never say "as an AI". Speak like a coach in their ear.`;
      const user = `LEAD PROFILE:\n${this.leadContext || "(no profile data)"}\n\n`
        + `SALES SCRIPT:\n${this.scriptContent || "(no script imported — coach from the profile and best practices)"}\n\n`
        + `RECENT CONVERSATION (most recent last):\n${recent}\n\n`
        + `What should the agent say or do next? Respond with the suggestion only — no preamble.`;
      const completion = await openai.chat.completions.create({
        model: "gpt-5.4",
        max_completion_tokens: 200,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      });
      const text = completion.choices[0]?.message?.content?.trim();
      if (text) {
        const sug = { text, at: Date.now() };
        this.suggestions.push(sug);
        if (this.suggestions.length > 100) this.suggestions = this.suggestions.slice(-100);
        this.broadcast({ type: "suggestion", suggestion: sug });
        this.persistSuggestions();
      }
    } catch (err) {
      logger.warn({ err, sessionId: this.sessionId }, "Coach LLM call failed");
    }
  }

  private persistTranscript() {
    const transcript = this.transcript
      .map((l) => `[${new Date(l.at).toISOString()}] ${l.speaker}: ${l.text}`)
      .join("\n");
    db.update(callSessions)
      .set({ transcript })
      .where(eq(callSessions.id, this.sessionId))
      .catch((err) => logger.warn({ err }, "Failed to persist transcript"));
  }

  private persistSuggestions() {
    const log = this.suggestions
      .map((s) => `[${new Date(s.at).toISOString()}] ${s.text}`)
      .join("\n");
    db.update(callSessions)
      .set({ suggestionsLog: log })
      .where(eq(callSessions.id, this.sessionId))
      .catch((err) => logger.warn({ err }, "Failed to persist suggestions"));
  }

  subscribe(res: Response) {
    this.subscribers.add(res);
    // Send snapshot of state to the new subscriber
    this.write(res, { type: "snapshot", transcript: this.transcript, suggestions: this.suggestions, ended: this.ended });
    res.on("close", () => {
      this.subscribers.delete(res);
    });
  }

  private write(res: Response, data: unknown) {
    try {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    } catch {
      // ignore broken pipe
    }
  }

  private broadcast(data: unknown) {
    for (const res of this.subscribers) this.write(res, data);
  }

  async end() {
    if (this.ended) return;
    this.ended = true;
    if (this.sttTimer) clearInterval(this.sttTimer);
    if (this.coachTimer) clearInterval(this.coachTimer);
    this.sttTimer = null;
    this.coachTimer = null;
    // Final flush
    await this.flushSttBuffers();
    this.broadcast({ type: "ended" });
    for (const res of this.subscribers) {
      try { res.end(); } catch { /* ignore */ }
    }
    this.subscribers.clear();
    if (this.streamSid) streamRegistry.delete(this.streamSid);
    sessionRegistry.delete(this.sessionId);
    await db.update(callSessions)
      .set({ status: "ended", endedAt: new Date() })
      .where(eq(callSessions.id, this.sessionId))
      .catch((err) => logger.warn({ err }, "Failed to mark session ended"));
  }
}

const sessionRegistry = new Map<string, CallCoach>();
const streamRegistry = new Map<string, CallCoach>();

export async function createCoach(opts: {
  sessionId: string; leadId: string; userId: string; scriptId: string | null;
}): Promise<CallCoach> {
  const coach = new CallCoach(opts);
  await coach.hydrate();
  sessionRegistry.set(opts.sessionId, coach);
  // Auto-end stale sessions after 60 minutes
  setTimeout(() => {
    if (sessionRegistry.has(opts.sessionId)) {
      void coach.end();
    }
  }, 60 * 60 * 1000);
  return coach;
}

export function getCoachBySession(sessionId: string): CallCoach | undefined {
  return sessionRegistry.get(sessionId);
}

export function getCoachByStream(streamSid: string): CallCoach | undefined {
  return streamRegistry.get(streamSid);
}

/** Used when a Stream connects before we know which session it belongs to.
 *  Twilio sends `customParameters.sessionId` in the start frame. */
export function attachStreamToSession(sessionId: string, streamSid: string): CallCoach | undefined {
  const coach = sessionRegistry.get(sessionId);
  if (!coach) return undefined;
  coach.attachStream(streamSid);
  return coach;
}
