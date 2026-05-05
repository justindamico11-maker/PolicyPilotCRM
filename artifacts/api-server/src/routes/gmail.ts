/**
 * Per-agent Gmail OAuth + inbox routes.
 *
 *  POST /api/gmail/oauth/url        (auth) → { url } — frontend redirects to this consent URL
 *  GET  /api/gmail/oauth/callback   (no auth — Google calls this)
 *  GET  /api/gmail/status           (auth) → { configured, connected, email }
 *  POST /api/gmail/disconnect       (auth)
 *  GET  /api/gmail/messages         (auth) → { messages: [...] }
 *  GET  /api/gmail/messages/:id     (auth) → full message + body
 *
 * The OAuth callback is mounted *before* the global Clerk auth gate
 * (see routes/index.ts) because Google's redirect has no Authorization
 * header. CSRF protection comes from the HMAC-signed `state`.
 */
import { Router, type IRouter } from "express";
import {
  buildAuthUrl,
  disconnectUser,
  exchangeCode,
  fetchUserEmail,
  getAccessTokenForUser,
  getUserStatus,
  isOAuthConfigured,
  saveUserTokens,
  verifyState,
} from "../lib/gmailOAuth";
import { logger } from "../lib/logger";

// ─── Public router (mounted before requireAuth) ──────────────────────────────

export const publicGmailRouter: IRouter = Router();

publicGmailRouter.get("/gmail/oauth/callback", async (req, res) => {
  const code = String(req.query["code"] ?? "");
  const state = String(req.query["state"] ?? "");
  const errParam = req.query["error"];

  // After the round-trip, drop the user back on the Email page with a
  // status flag so the UI can show a toast.
  const redirect = (status: string) =>
    res.redirect(`/email?gmail=${encodeURIComponent(status)}`);

  if (errParam) {
    logger.info({ err: errParam }, "Gmail OAuth user-cancelled or errored");
    return redirect("denied");
  }
  if (!code || !state) return redirect("missing_code");

  const userId = verifyState(state);
  if (!userId) return redirect("bad_state");

  try {
    const tokens = await exchangeCode(code);
    const email = await fetchUserEmail(tokens.access_token);
    await saveUserTokens(userId, tokens, email);
    return redirect("connected");
  } catch (err) {
    logger.error({ err, userId }, "Gmail OAuth callback failed");
    return redirect("error");
  }
});

// ─── Authenticated router ────────────────────────────────────────────────────

const router: IRouter = Router();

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
  const stack: GmailPart[] = [{ mimeType: payload.mimeType, body: payload.body, parts: payload.parts }];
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
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

async function gmailFetch<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`https://gmail.googleapis.com${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gmail ${res.status}: ${text || res.statusText}`);
  }
  return (await res.json()) as T;
}

router.get("/gmail/status", async (req, res) => {
  try {
    const status = await getUserStatus(req.userId!);
    res.json(status);
  } catch (err) {
    logger.error({ err }, "Gmail status failed");
    res.status(500).json({ error: "status_failed" });
  }
});

router.post("/gmail/oauth/url", async (req, res) => {
  try {
    if (!isOAuthConfigured()) {
      res.status(503).json({ error: "oauth_not_configured" });
      return;
    }
    const url = buildAuthUrl(req.userId!);
    res.json({ url });
  } catch (err) {
    logger.error({ err }, "Failed to build Gmail OAuth URL");
    res.status(500).json({ error: "url_failed" });
  }
});

router.post("/gmail/disconnect", async (req, res) => {
  try {
    await disconnectUser(req.userId!);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Gmail disconnect failed");
    res.status(500).json({ error: "disconnect_failed" });
  }
});

router.get("/gmail/messages", async (req, res) => {
  try {
    const token = await getAccessTokenForUser(req.userId!);
    if (!token) {
      res.status(401).json({ error: "not_connected" });
      return;
    }
    const max = Math.min(Number(req.query["limit"] ?? 20), 50);
    const list = await gmailFetch<{ messages?: { id: string }[] }>(
      token,
      `/gmail/v1/users/me/messages?maxResults=${max}&labelIds=INBOX`,
    );
    const ids = (list.messages ?? []).map((m) => m.id);
    const messages = await Promise.all(
      ids.map(async (id) => {
        const m = await gmailFetch<GmailMessage>(
          token,
          `/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        );
        const headers = m.payload?.headers;
        return {
          id: m.id,
          threadId: m.threadId ?? null,
          subject: header(headers, "Subject") || "(no subject)",
          from: header(headers, "From"),
          date:
            header(headers, "Date") ||
            (m.internalDate ? new Date(Number(m.internalDate)).toISOString() : ""),
          snippet: m.snippet ?? "",
          unread: (m.labelIds ?? []).includes("UNREAD"),
        };
      }),
    );
    res.json({ messages });
  } catch (err) {
    logger.error({ err }, "Failed to list Gmail messages");
    res.status(502).json({ error: "list_failed" });
  }
});

router.get("/gmail/messages/:id", async (req, res) => {
  try {
    const token = await getAccessTokenForUser(req.userId!);
    if (!token) {
      res.status(401).json({ error: "not_connected" });
      return;
    }
    const m = await gmailFetch<GmailMessage>(
      token,
      `/gmail/v1/users/me/messages/${req.params.id}?format=full`,
    );
    const headers = m.payload?.headers;
    res.json({
      id: m.id,
      subject: header(headers, "Subject") || "(no subject)",
      from: header(headers, "From"),
      to: header(headers, "To"),
      date:
        header(headers, "Date") ||
        (m.internalDate ? new Date(Number(m.internalDate)).toISOString() : ""),
      body: extractBody(m.payload),
    });
  } catch (err) {
    logger.error({ err }, "Failed to fetch Gmail message");
    res.status(502).json({ error: "fetch_failed" });
  }
});

export default router;
