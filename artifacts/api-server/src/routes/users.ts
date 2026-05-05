import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, users } from "@workspace/db";
import {
  upsertUserFromClerk,
  toPublicProfile,
  searchTeamUsers,
  formatDisplayName,
} from "../lib/users";

const router = Router();

/** Get the current user's profile. */
router.get("/users/me", async (req, res) => {
  try {
    const userId = req.userId!;
    const profile = await upsertUserFromClerk(userId);
    res.json(toPublicProfile(profile));
  } catch (err) {
    req.log.error({ err }, "Failed to load profile");
    res.status(500).json({ error: "Failed to load profile" });
  }
});

/** Update first name / last name / phone on the current user's profile. */
router.patch("/users/me", async (req, res) => {
  try {
    const userId = req.userId!;
    const firstName = String(req.body?.firstName ?? "").trim().slice(0, 80);
    const lastName = String(req.body?.lastName ?? "").trim().slice(0, 80);
    const phoneNumber = String(req.body?.phoneNumber ?? "").trim().slice(0, 30);

    if (!firstName || !lastName) {
      res.status(400).json({ error: "First name and last name are required" });
      return;
    }

    // Make sure the row exists, then patch the editable fields.
    const existing = await upsertUserFromClerk(userId);
    const displayName = formatDisplayName({ firstName, lastName, email: existing.email });

    const [row] = await db
      .update(users)
      .set({ firstName, lastName, phoneNumber, displayName, updatedAt: new Date() })
      .where(eq(users.clerkUserId, userId))
      .returning();

    res.json(toPublicProfile(row!));
  } catch (err) {
    req.log.error({ err }, "Failed to update profile");
    res.status(500).json({ error: "Failed to update profile" });
  }
});

/**
 * Search teammates for @mention autocomplete. Results are restricted to
 * users on at least one of the requester's teams.
 */
router.get("/users/search", async (req, res) => {
  try {
    const userId = req.userId!;
    const q = String(req.query["q"] ?? "");
    const results = await searchTeamUsers(userId, q, 10);
    res.json(results);
  } catch (err) {
    req.log.error({ err }, "Failed to search users");
    res.status(500).json({ error: "Failed to search users" });
  }
});

export default router;
