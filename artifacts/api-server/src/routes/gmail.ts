/**
 * Gmail integration — read-only inbox view for the agent's connected
 * Google account. Uses the Replit Connectors SDK so OAuth2 token
 * acquisition + refresh is handled by the platform proxy. The agent
 * connects their Gmail account via the Auth pane on the workspace
 * (connector id: ccfg_google-mail_…).
 *
 * Routes:
 *   GET /api/gmail/status         → { connected: bool, email?: string }
 *   GET /api/gmail/messages       → { messages: [{ id, subject, from, snippet, date, unread }] }
 *   GET /api/gmail/messages/:id   → { id, subject, from, to, date, body }
 */
import { Router, type IRouter } from "express";
import { ReplitConnectors } from "@replit/connectors-sdk";

const router: IRouter = Router();
const connectors = new ReplitConnectors();

type GmailHeader = { name: string; value: string };
type GmailPart = {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
};
type GmailMessage = {
  id: string;
  threadId?: string;
  snippet?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: { headers?: GmailHeader[]; mimeType?: string; body?: GmailPart["body"]; parts?: GmailPart[] };
};

function header(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return "";
  const h = headers.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value ?? "";
}

/** Walk a MIME tree and return the best human-readable body, preferring
 *  text/plain so we don't have to render arbitrary HTML. */
function extractBody(payload: GmailMessage["payload"]): string {
  if (!payload) return "";
  const stack: GmailPart[] = [{
    mimeType: payload.mimeType,
    body: payload.body,
    parts: payload.parts,
  }];
  let html = "";
  while (stack.length) {
    const p = stack.pop()!;
    if (p.parts && p.parts.length) {
      stack.push(...p.parts);
      continue;
    }
    const data = p.body?.data;
    if (!data) continue;
    const decoded = Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    if (p.mimeType === "text/plain") return decoded;
    if (p.mimeType === "text/html" && !html) html = decoded;
  }
  // Strip tags as a last-ditch fallback if only HTML was provided.
  return html.replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

async function gmailFetch<T>(path: string): Promise<T> {
  const res = await connectors.proxy("google-mail", path, { method: "GET" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gmail ${res.status}: ${text || res.statusText}`);
  }
  return (await res.json()) as T;
}

router.get("/gmail/status", async (req, res) => {
  try {
    const profile = await gmailFetch<{ emailAddress?: string }>("/gmail/v1/users/me/profile");
    res.json({ connected: true, email: profile.emailAddress ?? null });
  } catch (err) {
    req.log.warn({ err }, "Gmail not connected");
    res.json({ connected: false });
  }
});

router.get("/gmail/messages", async (req, res) => {
  try {
    const max = Math.min(Number(req.query.limit ?? 20), 50);
    // Pull recent messages from the inbox; Gmail's list endpoint only
    // returns ids, so we fetch each in metadata mode for the headers.
    const list = await gmailFetch<{ messages?: { id: string }[] }>(
      `/gmail/v1/users/me/messages?maxResults=${max}&labelIds=INBOX`,
    );
    const ids = (list.messages ?? []).map((m) => m.id);
    const messages = await Promise.all(
      ids.map(async (id) => {
        const m = await gmailFetch<GmailMessage>(
          `/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        );
        const headers = m.payload?.headers;
        return {
          id: m.id,
          threadId: m.threadId ?? null,
          subject: header(headers, "Subject") || "(no subject)",
          from: header(headers, "From"),
          date: header(headers, "Date") || (m.internalDate ? new Date(Number(m.internalDate)).toISOString() : ""),
          snippet: m.snippet ?? "",
          unread: (m.labelIds ?? []).includes("UNREAD"),
        };
      }),
    );
    res.json({ messages });
  } catch (err) {
    req.log.error({ err }, "Failed to list Gmail messages");
    res.status(502).json({ error: "Failed to load Gmail inbox", connected: false });
  }
});

router.get("/gmail/messages/:id", async (req, res) => {
  try {
    const m = await gmailFetch<GmailMessage>(
      `/gmail/v1/users/me/messages/${req.params.id}?format=full`,
    );
    const headers = m.payload?.headers;
    res.json({
      id: m.id,
      subject: header(headers, "Subject") || "(no subject)",
      from: header(headers, "From"),
      to: header(headers, "To"),
      date: header(headers, "Date") || (m.internalDate ? new Date(Number(m.internalDate)).toISOString() : ""),
      body: extractBody(m.payload),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to fetch Gmail message");
    res.status(502).json({ error: "Failed to load message" });
  }
});

export default router;
