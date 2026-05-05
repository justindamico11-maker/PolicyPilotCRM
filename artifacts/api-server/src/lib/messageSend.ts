import { sendSmsViaTwilio } from "./twilioSend";
import { sendMessageViaSendblue, isSendblueConfigured } from "./sendblueSend";
import { logger } from "./logger";

export type MessageChannel = "twilio" | "sendblue";

export type MessageChannelPref = MessageChannel | "auto";

export interface SendMessageOptions {
  to: string;
  body: string;
  /**
   * Which channel to use:
   *  - "sendblue" = try SendBlue (iMessage); fall back to Twilio if SendBlue
   *                  is not configured or the API call fails. Always falls back
   *                  so the message gets delivered.
   *  - "twilio"   = always use Twilio (regular SMS).
   *  - "auto"     = same as "sendblue" — try iMessage first, fall back to SMS.
   */
  channel?: MessageChannelPref;
}

export interface SendMessageResult {
  success: boolean;
  /** The channel that actually delivered the message. */
  channel: MessageChannel | null;
  /** "iMessage" when SendBlue delivered as a blue bubble; "SMS" otherwise. */
  service: "iMessage" | "SMS" | null;
  /** Provider-specific id for traceability. Twilio = SID, SendBlue = handle. */
  providerId?: string;
  /** True when SendBlue auto-downgraded the message to SMS. */
  wasDowngraded?: boolean;
  /** True when we wanted SendBlue but had to fall back to Twilio. */
  fellBackToTwilio?: boolean;
  error?: string;
}

/**
 * Single entry point for sending an outbound text. Encapsulates channel
 * selection and the SendBlue → Twilio fallback so callers (the SMS route,
 * the AI auto-reply path, bulk SMS, etc.) all behave consistently.
 */
export async function sendMessage(opts: SendMessageOptions): Promise<SendMessageResult> {
  const channel: MessageChannelPref = opts.channel ?? "twilio";

  // Caller explicitly wants Twilio (or no preference set) — go straight there.
  if (channel === "twilio") {
    const r = await sendSmsViaTwilio(opts.to, opts.body);
    return {
      success: r.success,
      channel: r.success ? "twilio" : null,
      service: r.success ? "SMS" : null,
      providerId: r.messageSid,
      error: r.error,
    };
  }

  // "sendblue" or "auto": try SendBlue first, fall back to Twilio on failure.
  if (!isSendblueConfigured()) {
    logger.info({ to: opts.to }, "SendBlue not configured — falling back to Twilio");
    const r = await sendSmsViaTwilio(opts.to, opts.body);
    return {
      success: r.success,
      channel: r.success ? "twilio" : null,
      service: r.success ? "SMS" : null,
      providerId: r.messageSid,
      error: r.error,
      fellBackToTwilio: true,
    };
  }

  const sb = await sendMessageViaSendblue(opts.to, opts.body);
  if (sb.success) {
    return {
      success: true,
      channel: "sendblue",
      service: sb.service ?? "iMessage",
      providerId: sb.messageHandle,
      wasDowngraded: sb.wasDowngraded,
    };
  }

  logger.warn({ to: opts.to, err: sb.error }, "SendBlue send failed — falling back to Twilio");
  const tw = await sendSmsViaTwilio(opts.to, opts.body);
  return {
    success: tw.success,
    channel: tw.success ? "twilio" : null,
    service: tw.success ? "SMS" : null,
    providerId: tw.messageSid,
    error: tw.success ? undefined : (tw.error ?? sb.error),
    fellBackToTwilio: true,
  };
}
