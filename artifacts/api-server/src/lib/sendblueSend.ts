import { logger } from "./logger";

export interface SendblueSendResult {
  success: boolean;
  /** SendBlue message handle, when available. */
  messageHandle?: string;
  /** "iMessage" when delivered as a blue bubble; "SMS" when downgraded. */
  service?: "iMessage" | "SMS";
  /** True when SendBlue downgraded the message to SMS (recipient is not on iMessage). */
  wasDowngraded?: boolean;
  error?: string;
}

const SENDBLUE_BASE = "https://api.sendblue.co/api";

/** Returns true when SendBlue API credentials are configured. */
export function isSendblueConfigured(): boolean {
  return Boolean(process.env["SENDBLUE_API_KEY_ID"] && process.env["SENDBLUE_API_SECRET_KEY"]);
}

/**
 * Send a message via SendBlue (iMessage when the recipient is on Apple, otherwise
 * SendBlue auto-downgrades to SMS). Never throws — returns success=false with an
 * error message so the caller can fall back to Twilio if desired.
 */
export async function sendMessageViaSendblue(
  to: string,
  body: string,
): Promise<SendblueSendResult> {
  const apiKeyId = process.env["SENDBLUE_API_KEY_ID"];
  const apiSecret = process.env["SENDBLUE_API_SECRET_KEY"];
  if (!apiKeyId || !apiSecret) {
    return { success: false, error: "SendBlue not configured" };
  }

  try {
    const res = await fetch(`${SENDBLUE_BASE}/send-message`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "sb-api-key-id": apiKeyId,
        "sb-api-secret-key": apiSecret,
      },
      body: JSON.stringify({
        number: to,
        content: body,
      }),
    });

    const text = await res.text();
    let data: Record<string, unknown> = {};
    try { data = text ? JSON.parse(text) : {}; } catch { /* non-JSON body */ }

    if (!res.ok) {
      const message =
        (typeof data["message"] === "string" && data["message"]) ||
        (typeof data["error_message"] === "string" && data["error_message"]) ||
        `SendBlue HTTP ${res.status}`;
      logger.warn({ status: res.status, body: text, to }, "sendMessageViaSendblue non-2xx");
      return { success: false, error: message };
    }

    const handle =
      (typeof data["message_handle"] === "string" && data["message_handle"]) ||
      undefined;
    const rawService = typeof data["service"] === "string" ? data["service"] : "";
    const service: "iMessage" | "SMS" | undefined =
      rawService === "iMessage" ? "iMessage" : rawService === "SMS" ? "SMS" : undefined;
    const wasDowngraded = data["was_downgraded"] === true;

    return { success: true, messageHandle: handle, service, wasDowngraded };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Unknown SendBlue error";
    logger.warn({ err, to }, "sendMessageViaSendblue failed");
    return { success: false, error };
  }
}
