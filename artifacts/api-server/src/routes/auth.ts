import { Router } from "express";
import jwt from "jsonwebtoken";
import { twilioRateLimit } from "../middleware/rateLimit";
import { logger } from "../lib/logger";

const router = Router();

/**
 * POST /api/auth/token
 * Accepts the agent password and returns a signed JWT (7-day expiry).
 * The password is verified against AGENT_PASSWORD env var.
 * The JWT is signed with JWT_SECRET (server-only).
 */
router.post(
  "/auth/token",
  twilioRateLimit(10, 60_000), // 10 attempts/min — brute-force guard
  (req, res) => {
    const { password } = req.body as { password?: string };
    const agentPassword = process.env["AGENT_PASSWORD"];
    const jwtSecret = process.env["JWT_SECRET"];

    if (!agentPassword || !jwtSecret) {
      logger.warn("AGENT_PASSWORD or JWT_SECRET not set — auth endpoint disabled");
      res.status(503).json({
        error:
          "Authentication is not configured on this server. Set AGENT_PASSWORD and JWT_SECRET environment variables.",
      });
      return;
    }

    if (!password || password !== agentPassword) {
      logger.warn({ ip: req.ip }, "Failed login attempt");
      res.status(401).json({ error: "Invalid password" });
      return;
    }

    const token = jwt.sign({ role: "agent" }, jwtSecret, { expiresIn: "7d" });
    logger.info({ ip: req.ip }, "Agent authenticated");
    res.json({ token });
  },
);

export default router;
