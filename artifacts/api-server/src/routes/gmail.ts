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
import { Router, type IRouter, json } from "express";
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
    // Default to 50 per page (was 20). Cap at 100 — fetching message
    // metadata is one HTTP call per id, so anything bigger turns into
    // a long fan-out and Gmail starts rate-limiting.
    const max = Math.min(Math.max(Number(req.query["limit"] ?? 50), 1), 100);
    const pageToken = typeof req.query["pageToken"] === "string" ? req.query["pageToken"] : "";
    const params = new URLSearchParams({ maxResults: String(max), labelIds: "INBOX" });
    if (pageToken) params.set("pageToken", pageToken);
    const list = await gmailFetch<{ messages?: { id: string }[]; nextPageToken?: string }>(
      token,
      `/gmail/v1/users/me/messages?${params.toString()}`,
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
    res.json({ messages, nextPageToken: list.nextPageToken ?? null });
  } catch (err) {
    logger.error({ err }, "Failed to list Gmail messages");
    res.status(502).json({ error: "list_failed" });
  }
});

/** RFC 2822 builder — Gmail's send API takes a base64url-encoded raw
 *  MIME message. We keep it text/plain to avoid HTML-escape footguns. */
function buildRawMessage(opts: {
  from: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
}): string {
  const headers = [
    `From: ${opts.from}`,
    `To: ${opts.to}`,
    opts.cc ? `Cc: ${opts.cc}` : null,
    opts.bcc ? `Bcc: ${opts.bcc}` : null,
    `Subject: ${opts.subject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
  ]
    .filter(Boolean)
    .join("\r\n");
  const mime = `${headers}\r\n\r\n${opts.body}`;
  return Buffer.from(mime, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

type SendBody = { to?: unknown; cc?: unknown; bcc?: unknown; subject?: unknown; body?: unknown };

router.post("/gmail/send", json(), async (req, res) => {
  try {
    const token = await getAccessTokenForUser(req.userId!);
    if (!token) {
      res.status(401).json({ error: "not_connected" });
      return;
    }
    const b = (req.body ?? {}) as SendBody;
    const to = typeof b.to === "string" ? b.to.trim() : "";
    if (!to) {
      res.status(400).json({ error: "invalid_input", message: "Recipient is required" });
      return;
    }
    const status = await getUserStatus(req.userId!);
    if (!status.email) {
      res.status(400).json({ error: "no_sender_email" });
      return;
    }
    const raw = buildRawMessage({
      from: status.email,
      to,
      cc: typeof b.cc === "string" && b.cc ? b.cc : undefined,
      bcc: typeof b.bcc === "string" && b.bcc ? b.bcc : undefined,
      subject: typeof b.subject === "string" ? b.subject : "",
      body: typeof b.body === "string" ? b.body : "",
    });
    const resp = await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
      },
    );
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      // 403 here typically means the user authorized us *before* we
      // added the gmail.send scope — surface a clear "reconnect"
      // signal so the UI can prompt them to re-grant.
      if (resp.status === 403) {
        res.status(403).json({ error: "send_scope_missing" });
        return;
      }
      logger.error({ status: resp.status, text }, "Gmail send failed");
      res.status(502).json({ error: "send_failed" });
      return;
    }
    const data = (await resp.json()) as { id?: string };
    res.json({ ok: true, id: data.id ?? null });
  } catch (err) {
    logger.error({ err }, "Gmail send threw");
    res.status(500).json({ error: "send_failed" });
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
