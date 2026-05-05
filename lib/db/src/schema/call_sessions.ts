import { pgTable, text, timestamp, index } from "drizzle-orm/pg-core";

export const callSessions = pgTable(
  "call_sessions",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id").notNull(),
    userId: text("user_id").notNull(),
    scriptId: text("script_id"),
    callSid: text("call_sid").default("").notNull(),
    streamSid: text("stream_sid").default("").notNull(),
    status: text("status").default("active").notNull(), // active | ended
    transcript: text("transcript").default("").notNull(),
    aiSummary: text("ai_summary").default("").notNull(),
    suggestionsLog: text("suggestions_log").default("").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => ({
    leadIdx: index("call_sessions_lead_idx").on(t.leadId),
    userIdx: index("call_sessions_user_idx").on(t.userId),
    callSidIdx: index("call_sessions_call_sid_idx").on(t.callSid),
    streamSidIdx: index("call_sessions_stream_sid_idx").on(t.streamSid),
  }),
);

export type CallSession = typeof callSessions.$inferSelect;
