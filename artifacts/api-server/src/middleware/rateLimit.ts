import type { Request, Response, NextFunction } from "express";
import { logger } from "../lib/logger";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitEntry>();

// Clean up expired entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store) {
    if (entry.resetAt < now) store.delete(key);
  }
}, 5 * 60 * 1000);

/**
 * Per-IP rate limiter for sensitive Twilio-backed routes.
 */
export function twilioRateLimit(max = 20, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip =
      (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ??
      req.socket.remoteAddress ??
      "unknown";

    const now = Date.now();
    let entry = store.get(ip);

    if (!entry || entry.resetAt < now) {
      entry = { count: 0, resetAt: now + windowMs };
      store.set(ip, entry);
    }

    entry.count++;

    if (entry.count > max) {
      logger.warn({ ip, path: req.path }, "Rate limit exceeded on Twilio route");
      res.status(429).json({ error: "Too many requests — please wait before trying again." });
      return;
    }

    next();
  };
}

/**
 * API-key gate for Twilio routes.
 *
 * Accepts the key via:
 *   - X-Internal-Key: <key>           (direct header, e.g. from web frontend)
 *   - Authorization: Bearer <key>     (standard bearer, used by mobile via setAuthTokenGetter)
 *
 * Behaviour:
 *  - INTERNAL_API_KEY set → require matching key; 401 if missing/wrong
 *  - INTERNAL_API_KEY NOT set + production → 503 (fail-closed; set the env var)
 *  - INTERNAL_API_KEY NOT set + development → allow through (dev mode)
 */
export function internalKeyGuard(req: Request, res: Response, next: NextFunction) {
  const requiredKey = process.env.INTERNAL_API_KEY;

  if (!requiredKey) {
    if (process.env.NODE_ENV === "production") {
      logger.warn({ path: req.path }, "Twilio route blocked: set INTERNAL_API_KEY in production");
      res.status(503).json({
        error:
          "Twilio outbound actions are disabled. Set the INTERNAL_API_KEY environment variable to enable them in production.",
      });
      return;
    }
    // Development: allow through without a key
    next();
    return;
  }

  const directKey = req.headers["x-internal-key"] as string | undefined;
  const bearerKey = (req.headers["authorization"] as string | undefined)
    ?.replace(/^Bearer\s+/i, "");
  const provided = directKey ?? bearerKey;

  if (!provided || provided !== requiredKey) {
    logger.warn({ path: req.path }, "Rejected request: missing or invalid API key");
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  next();
}
