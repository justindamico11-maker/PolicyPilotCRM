import { boolean, pgTable, real, text, timestamp, index } from "drizzle-orm/pg-core";

/**
 * Local cache of Clerk user profiles. Source of truth for the parts of a
 * profile we extend ourselves (firstName, lastName, phoneNumber) and a
 * read-optimized denormalization of Clerk fields (email, displayName)
 * so we can avoid Clerk API roundtrips when rendering activity / notes.
 *
 * Keyed by the Clerk user id so we can plug it directly into existing
 * tables that store `userId: text` (lead_notes.authorUserId,
 * lead_activity.userId, call_sessions.userId, team_members.userId, etc.).
 */
export const users = pgTable(
  "users",
  {
    clerkUserId: text("clerk_user_id").primaryKey(),
    email: text("email").default("").notNull(),
    firstName: text("first_name").default("").notNull(),
    lastName: text("last_name").default("").notNull(),
    phoneNumber: text("phone_number").default("").notNull(),
    /** Cached "First Last" used for sort + cheap render. */
    displayName: text("display_name").default("").notNull(),
    /**
     * Set the first time the user dismisses or finishes the in-app tutorial.
     * Null means "never seen" — the player auto-pops on next sign-in.
     */
    tutorialSeenAt: timestamp("tutorial_seen_at", { withTimezone: true }),
    /** When ON, AI auto-sends drafted replies to inbound texts.
     *  When OFF (default), drafts are queued for one-tap approval. */
    aiAutoReplyEnabled: boolean("ai_auto_reply_enabled").default(false).notNull(),
    /** When ON, AI auto-books appointments parsed from inbound texts.
     *  When OFF (default), the proposed appointment is queued for approval. */
    aiAutoBookEnabled: boolean("ai_auto_book_enabled").default(false).notNull(),
    /**
     * When ON, the spoken "this call may be recorded" disclosure is suppressed
     * at the start of coached/streamed calls. The agent is responsible for
     * having obtained consent another way (especially in two-party-consent
     * states like CA, FL, IL, MD, MA, MT, NV, NH, PA, WA).
     */
    skipRecordingDisclosure: boolean("skip_recording_disclosure").default(false).notNull(),
    /**
     * Which messaging channel the user prefers for outbound SMS:
     *  - "twilio"   = regular SMS via Twilio (green bubble on iPhone). Default.
     *  - "sendblue" = iMessage via SendBlue (blue bubble on iPhone), with
     *                 automatic Twilio fallback when the recipient isn't on
     *                 iMessage or SendBlue isn't configured.
     */
    defaultMessageChannel: text("default_message_channel").default("twilio").notNull(),
    /**
     * Agent's commission share of the annual premium, expressed as a
     * percentage (0-100). Drives the "Your cut" tile on the dashboard:
     *   yourCut = netAnnualPremium * commissionPercent / 100
     * Default 0 so new users see $0 until they set their own number.
     */
    commissionPercent: real("commission_percent").default(0).notNull(),
    /** State-issued life insurance license number displayed on the dashboard. */
    insuranceLicenseNumber: text("insurance_license_number").default("").notNull(),
    /** Object path for the agent's digital business card image (sent as MMS). */
    businessCardUrl: text("business_card_url").default("").notNull(),
    /** Object path for the agent's insurance license document image (sent as MMS). */
    insuranceLicenseUrl: text("insurance_license_url").default("").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    emailIdx: index("users_email_idx").on(t.email),
    displayNameIdx: index("users_display_name_idx").on(t.displayName),
  }),
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
