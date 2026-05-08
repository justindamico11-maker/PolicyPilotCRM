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

/** Toggle AI auto-reply / auto-book preferences and pick the default
 *  outbound messaging channel. All fields are optional — only the ones
 *  present in the body are updated. */
router.patch("/users/me/ai-settings", async (req, res) => {
  try {
    const userId = req.userId!;
    const update: {
      aiAutoReplyEnabled?: boolean;
      aiAutoBookEnabled?: boolean;
      skipRecordingDisclosure?: boolean;
      defaultMessageChannel?: "twilio" | "sendblue";
      updatedAt: Date;
    } = { updatedAt: new Date() };
    if (typeof req.body?.aiAutoReplyEnabled === "boolean") {
      update.aiAutoReplyEnabled = req.body.aiAutoReplyEnabled;
    }
    if (typeof req.body?.aiAutoBookEnabled === "boolean") {
      update.aiAutoBookEnabled = req.body.aiAutoBookEnabled;
    }
    if (typeof req.body?.skipRecordingDisclosure === "boolean") {
      update.skipRecordingDisclosure = req.body.skipRecordingDisclosure;
    }
    if (typeof req.body?.defaultMessageChannel === "string") {
      update.defaultMessageChannel =
        req.body.defaultMessageChannel === "sendblue" ? "sendblue" : "twilio";
    }
    await upsertUserFromClerk(userId);
    const [row] = await db
      .update(users)
      .set(update)
      .where(eq(users.clerkUserId, userId))
      .returning();
    res.json(toPublicProfile(row!));
  } catch (err) {
    req.log.error({ err }, "Failed to update AI settings");
    res.status(500).json({ error: "Failed to update AI settings" });
  }
});

/**
 * Update the agent's commission percentage. Clamped to [0, 100] so the
 * dashboard's "Your cut" tile can't go negative or exceed the full premium.
 */
router.patch("/users/me/commission", async (req, res) => {
  try {
    const userId = req.userId!;
    const raw = Number(req.body?.commissionPercent);
    if (!Number.isFinite(raw)) {
      res.status(400).json({ error: "commissionPercent must be a number" });
      return;
    }
    const commissionPercent = Math.max(0, Math.min(100, raw));
    await upsertUserFromClerk(userId);
    const [row] = await db
      .update(users)
      .set({ commissionPercent, updatedAt: new Date() })
      .where(eq(users.clerkUserId, userId))
      .returning();
    res.json(toPublicProfile(row!));
  } catch (err) {
    req.log.error({ err }, "Failed to update commission");
    res.status(500).json({ error: "Failed to update commission" });
  }
});

/** Save business card and/or insurance license object paths after upload. */
router.patch("/users/me/media", async (req, res) => {
  try {
    const userId = req.userId!;
    const update: { businessCardUrl?: string; insuranceLicenseUrl?: string; updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (typeof req.body?.businessCardUrl === "string") {
      update.businessCardUrl = req.body.businessCardUrl.trim().slice(0, 500);
    }
    if (typeof req.body?.insuranceLicenseUrl === "string") {
      update.insuranceLicenseUrl = req.body.insuranceLicenseUrl.trim().slice(0, 500);
    }
    await upsertUserFromClerk(userId);
    const [row] = await db
      .update(users)
      .set(update)
      .where(eq(users.clerkUserId, userId))
      .returning();
    res.json(toPublicProfile(row!));
  } catch (err) {
    req.log.error({ err }, "Failed to update media URLs");
    res.status(500).json({ error: "Failed to update media URLs" });
  }
});

/** Save the agent's life insurance license number. */
router.patch("/users/me/license", async (req, res) => {
  try {
    const userId = req.userId!;
    const insuranceLicenseNumber = String(req.body?.insuranceLicenseNumber ?? "").trim().slice(0, 100);
    await upsertUserFromClerk(userId);
    const [row] = await db
      .update(users)
      .set({ insuranceLicenseNumber, updatedAt: new Date() })
      .where(eq(users.clerkUserId, userId))
      .returning();
    res.json(toPublicProfile(row!));
  } catch (err) {
    req.log.error({ err }, "Failed to update license number");
    res.status(500).json({ error: "Failed to update license number" });
  }
});

/**
 * Mark the in-app tutorial as seen for the current user. Idempotent — only
 * sets the timestamp the first time, so re-opening the tutorial later from
 * the sidebar won't change the original "first seen" value.
 */
router.post("/users/me/tutorial-seen", async (req, res) => {
  try {
    const userId = req.userId!;
    // Make sure a row exists.
    const existing = await upsertUserFromClerk(userId);
    if (!existing.tutorialSeenAt) {
      await db
        .update(users)
        .set({ tutorialSeenAt: new Date(), updatedAt: new Date() })
        .where(eq(users.clerkUserId, userId));
    }
    const refreshed = await upsertUserFromClerk(userId);
    res.json(toPublicProfile(refreshed));
  } catch (err) {
    req.log.error({ err }, "Failed to mark tutorial seen");
    res.status(500).json({ error: "Failed to mark tutorial seen" });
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
