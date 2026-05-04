import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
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
 * JWT guard for Twilio cost-bearing routes.
 *
 * Verifies the Bearer JWT in the Authorization header against JWT_SECRET.
 * The JWT is issued by POST /api/auth/token after successful agent login.
 * The secret never leaves the server — the mobile authenticates dynamically.
 *
 * Behaviour:
 *  - JWT_SECRET set + valid token → allow
 *  - JWT_SECRET set + missing/invalid token → 401
 *  - JWT_SECRET NOT set + production → 503 (fail-closed; set the env var)
 *  - JWT_SECRET NOT set + development → allow through (dev mode)
 */
export function jwtGuard(req: Request, res: Response, next: NextFunction) {
  const jwtSecret = process.env["JWT_SECRET"];

  if (!jwtSecret) {
    if (process.env["NODE_ENV"] === "production") {
      logger.warn({ path: req.path }, "Twilio route blocked: JWT_SECRET not set in production");
      res.status(503).json({
        error:
          "Authentication is not configured. Set JWT_SECRET and AGENT_PASSWORD environment variables.",
      });
      return;
    }
    // Development: allow through without auth
    next();
    return;
  }

  const authHeader = req.headers["authorization"] as string | undefined;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;

  if (!token) {
    logger.warn({ path: req.path }, "Rejected request: missing Authorization header");
    res.status(401).json({ error: "Unauthorized — login required" });
    return;
  }

  try {
    jwt.verify(token, jwtSecret);
    next();
  } catch (err: unknown) {
    const reason = err instanceof jwt.TokenExpiredError ? "token expired" : "invalid token";
    logger.warn({ path: req.path, reason }, "Rejected request: JWT verification failed");
    res.status(401).json({ error: `Unauthorized — ${reason}` });
  }
}

// Keep for backward compatibility — use jwtGuard for new routes
export { jwtGuard as internalKeyGuard };
