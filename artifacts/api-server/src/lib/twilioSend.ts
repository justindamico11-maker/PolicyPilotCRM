import twilio from "twilio";
import { logger } from "./logger";

export interface TwilioSendResult {
  success: boolean;
  messageSid?: string;
  error?: string;
}

/** Send a single SMS via Twilio. Returns success=false if Twilio is not
 *  configured or the API call throws — never throws upward. */
export async function sendSmsViaTwilio(to: string, body: string): Promise<TwilioSendResult> {
  const SID = process.env["TWILIO_ACCOUNT_SID"];
  const TOKEN = process.env["TWILIO_AUTH_TOKEN"];
  const FROM = process.env["TWILIO_FROM_NUMBER"];
  if (!SID || !TOKEN || !FROM) {
    return { success: false, error: "Twilio not configured" };
  }
  try {
    const client = twilio(SID, TOKEN);
    const msg = await client.messages.create({ body, from: FROM, to });
    return { success: true, messageSid: msg.sid };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Unknown Twilio error";
    logger.warn({ err, to }, "sendSmsViaTwilio failed");
    return { success: false, error };
  }
}

/** Send an MMS via Twilio with a media URL (for business cards, license images, etc.).
 *  Falls back gracefully if Twilio is not configured. */
export async function sendMmsViaTwilio(
  to: string,
  body: string,
  mediaUrl: string,
): Promise<TwilioSendResult> {
  const SID = process.env["TWILIO_ACCOUNT_SID"];
  const TOKEN = process.env["TWILIO_AUTH_TOKEN"];
  const FROM = process.env["TWILIO_FROM_NUMBER"];
  if (!SID || !TOKEN || !FROM) {
    return { success: false, error: "Twilio not configured" };
  }
  try {
    const client = twilio(SID, TOKEN);
    const msg = await client.messages.create({ body, from: FROM, to, mediaUrl: [mediaUrl] });
    return { success: true, messageSid: msg.sid };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Unknown Twilio MMS error";
    logger.warn({ err, to }, "sendMmsViaTwilio failed");
    return { success: false, error };
  }
}
