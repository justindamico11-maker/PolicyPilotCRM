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
 * Limits to `max` requests per `windowMs` per IP.
 */
export function twilioRateLimit(max = 20, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim()
      ?? req.socket.remoteAddress
      ?? "unknown";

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
 * Optional API-key gate for Twilio routes.
 * When INTERNAL_API_KEY env var is set, requests must include
 * an `X-Internal-Key: <key>` header to proceed.
 * If the env var is NOT set, all requests pass through (open dev mode).
 */
export function internalKeyGuard(req: Request, res: Response, next: NextFunction) {
  const requiredKey = process.env.INTERNAL_API_KEY;
  if (!requiredKey) {
    // Not configured — allow all (set INTERNAL_API_KEY in production)
    next();
    return;
  }
  const provided = req.headers["x-internal-key"] as string | undefined;
  if (!provided || provided !== requiredKey) {
    logger.warn({ path: req.path }, "Rejected request: missing or invalid X-Internal-Key");
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}
