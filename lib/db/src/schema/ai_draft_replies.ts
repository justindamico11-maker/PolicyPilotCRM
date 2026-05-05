import { pgTable, text, timestamp, index, serial } from "drizzle-orm/pg-core";

export const AI_DRAFT_INTENTS = [
  "interested",
  "not_interested",
  "asking_question",
  "picked_time",
  "other",
] as const;
export type AiDraftIntent = (typeof AI_DRAFT_INTENTS)[number];

export const AI_DRAFT_STATUSES = ["pending", "sent", "dismissed"] as const;
export type AiDraftStatus = (typeof AI_DRAFT_STATUSES)[number];

/**
 * AI-drafted replies to inbound SMS. When auto-reply is OFF, these sit in a
 * "drafts" inbox for the agent to one-tap send. When auto-reply is ON, the
 * row is created with status="sent" the moment we send it (kept as audit log).
 */
export const aiDraftReplies = pgTable(
  "ai_draft_replies",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    leadId: text("lead_id").notNull(),
    inboundActivityId: serial("inbound_activity_id").notNull(),
    inboundMessage: text("inbound_message").default("").notNull(),
    draftMessage: text("draft_message").default("").notNull(),
    intent: text("intent").$type<AiDraftIntent>().default("other").notNull(),
    /** ISO datetime string parsed from the lead's reply, when intent=picked_time. */
    proposedAppointmentAt: text("proposed_appointment_at"),
    status: text("status").$type<AiDraftStatus>().default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    userIdx: index("ai_draft_replies_user_idx").on(t.userId),
    leadIdx: index("ai_draft_replies_lead_idx").on(t.leadId),
    statusIdx: index("ai_draft_replies_status_idx").on(t.status),
  }),
);

export type AiDraftReply = typeof aiDraftReplies.$inferSelect;
export type InsertAiDraftReply = typeof aiDraftReplies.$inferInsert;
