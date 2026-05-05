# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## In-App Notifications

- **`notifications` table** (one row per recipient) with `type` =
  `"mention" | "sms_in"`, optional `leadId` / `noteId`, a short `title` /
  `body` preview, and a nullable `readAt` that drives the unread badge.
- **Triggers**: `routes/notes.ts` fires a "mention" notification for every
  tagged teammate when a note is posted; `routes/twilio.ts` inbound SMS
  webhook fires a "sms_in" notification for the lead's owner whenever a
  matched lead replies. Notifications are created via
  `lib/notifications.ts#createNotifications`, which is fire-and-forget so
  failures never break the originating action.
- **Endpoints**: `GET /api/notifications`, `GET /api/notifications/unread-count`,
  `POST /api/notifications/mark-all-read`, `POST /api/notifications/:id/read`.
- **UI**: `components/NotificationBell.tsx` lives in the sidebar header
  (top of the left nav). Unread count polls every 25s; the dropdown lazy-
  loads the full list on open, marks an item read on click and routes to
  `/leads/:leadId`.

## User Profiles + @Mentions

- **`users` table** caches Clerk profiles plus three fields collected by the
  app itself: `firstName`, `lastName`, `phoneNumber` (+ a denormalized
  `displayName`). Keyed by `clerkUserId`, so any column already storing a
  Clerk userId (note authors, activity rows, call sessions, team members)
  can join directly.
- **`note_mentions`** is a join table linking `lead_notes.id` →
  `mentionedUserId` (Clerk id). Mentions are stored separately rather than
  parsed from text so we can show live names even if a teammate renames.
- **Profile gate** (`pages/CompleteProfile.tsx`, mounted by `App.tsx`'s
  `ProfileGate`) intercepts every signed-in render until first/last/phone
  are filled in. Backed by `GET/PATCH /api/users/me`.
- **MentionTextarea** (`components/MentionTextarea.tsx`) drives the `@`
  autocomplete: detects an active `@token` before the cursor, calls
  `GET /api/users/search?q=`, inserts `@First Last ` and tracks the user id.
  POST `/api/leads/:id/notes` accepts `{ content, mentionedUserIds[] }`.
- **Notes/activity hydration**: `GET /api/leads/:id/notes` and
  `GET /api/leads/:id/activity` batch-fetch profile rows via
  `getProfilesByIds` and return `authorName` / `userName` so the UI never
  has to render raw emails. `lib/users.ts#searchTeamUsers` constrains
  results to teammates of the requester.

## In-App Tutorial

- **`users.tutorial_seen_at`** (timestamptz, nullable) tracks whether the
  user has dismissed/finished the animated walkthrough. NULL means
  "never seen" → the player auto-pops on the next sign-in.
- **`POST /api/users/me/tutorial-seen`** is idempotent: only sets the
  timestamp the first time, returns the refreshed `PublicProfile` (which
  now includes `tutorialSeenAt: string | null`). The web client calls
  `markTutorialSeen()` on close and seeds the `["me"]` query cache with
  the response so the auto-open effect doesn't re-fire.
- **`components/TutorialPlayer.tsx`** is a 12-chapter Framer-Motion
  animated player (Welcome → Pipeline → Add Lead → Notes/@Mentions →
  Calls → Texts → Bulk Outreach → AI Replies → Mark Sold/Cancelled →
  Sales Dashboard → Notifications → Done). The Outcome chapter shows
  all four buttons (Sold / In Progress / Dead / Cancelled) with the
  premium-entry dialog popping out of the Sold tap; the Sales
  Dashboard chapter animates the four KPI tiles, the recent
  sold/cancelled list, and slides in the calendar popover with a
  highlighted month so agents see they can browse history. rAF-driven
  5.5s/chapter auto-advance with a segmented top progress bar.
  Controls: prev / next / pause / replay / skip; Esc + arrow-key
  shortcuts. The rAF effect depends only on `[open, playing]` and uses
  an `indexRef` so chapter swaps don't fire cleanup and corrupt
  pause-elapsed bookkeeping.
- **`components/Layout.tsx`** reads the cached profile via
  `useQuery(["me"])` (same key as `ProfileGate`), auto-opens the player
  when `tutorialSeenAt == null`, and renders a pinned "Tutorial" button
  at the bottom of the sidebar (with a "New" badge while unseen) so the
  user can replay any time.

## Real-Time AI Call Coach (Twilio + OpenAI)

The api-server runs an HTTP + WebSocket hybrid (`http.createServer` + `ws`).

- **Twilio Media Streams** connect to `wss://<host>/api/twilio/media`. The session UUID is passed via `<Stream><Parameter name="sessionId" value="..." /></Stream>` in the bridged-call TwiML.
- **`lib/coach.ts`** owns one `CallCoach` per active call: buffers μ-law audio per leg, flushes every 3s through `gpt-4o-mini-transcribe`, runs an `gpt-5.4` coaching prompt every 8s, broadcasts to SSE subscribers, and persists transcript + suggestions to `call_sessions`.
- **`lib/audio.ts`** decodes μ-law → PCM16 and builds a WAV header for upload to OpenAI.
- **Frontend** uses `EventSource` (cookies via Clerk session) to stream into `LiveCallCoach.tsx`.
- **Scripts library** (`call_scripts` table): personal or team-shared. Upload `.txt`/`.pdf`/`.docx` via `mammoth`/`pdf-parse`, or paste directly. Each script also carries a `category` (`general` | `fresh_outreach` | `aged_outreach` | `auto_reply_system`) so the bulk-SMS flow can route by lead freshness.

## AI SMS — Bulk Outreach + Inbound Auto-Reply / Auto-Book

End-to-end "AI handles your texts" loop layered on top of the existing
Twilio bridge. Designed so the agent stays in control by default and only
opts into automation when ready.

- **Schema**:
  - `call_scripts.category` text, default `general` (above).
  - `users.ai_auto_reply_enabled` + `users.ai_auto_book_enabled` booleans
    (both default `false`); surfaced through `GET /api/users/me`'s
    `PublicProfile`.
  - `ai_draft_replies` table: `(id, userId, leadId, inboundActivityId,
    intent, draftMessage, proposedAppointmentAt, status pending|sent|dismissed,
    createdAt, updatedAt)`.
- **Default scripts** (`lib/seedScripts.ts`): the first time a user hits
  `GET /api/scripts`, two starter scripts are seeded — a warm
  `fresh_outreach` intro and a softer `aged_outreach` re-engagement —
  both using `{{firstName}}` / `{{name}}` / `{{mortgageCompany}}` /
  `{{loanAmount}}` tokens consumed by `lib/personalize.ts`.
- **Bulk SMS** (`POST /api/leads/bulk-sms`): accepts
  `{ leadIds, freshScriptId?, agedScriptId?, message? }`. Each lead picks
  a script by its `freshness` label, falling back to a flat message;
  bodies are personalized, sent through `lib/twilioSend.ts`, and logged
  into `lead_activity` as `sms_out`. Throttled to ~5 msg/s. **Script
  IDs are validated against owner-or-team visibility (`loadVisibleScript`)
  so a guessed scriptId can't leak another tenant's text.** The
  `Pipeline.tsx` bulk-SMS dialog renders Fresh / Aged pickers side by
  side with selection counts and a personalized preview using the first
  matching lead.
- **AI classifier** (`lib/aiSms.ts`): single `classifyInbound()` call to
  `gpt-4o-mini` returns `{ intent, draftReply, proposedAppointmentAt }`
  with `intent ∈ {interested, not_interested, asking_question,
  picked_time, other}`. Falls back to keyword heuristics if the model
  is unavailable, so the inbound webhook always returns a usable draft.
- **Inbound webhook** (`routes/twilio.ts`): responds `200 OK` to Twilio
  immediately, then runs the AI work asynchronously. For each matched
  lead it persists an `ai_draft_replies` row, fires an `sms_in`
  notification, and applies the owner's prefs:
  - `aiAutoReplyEnabled` → send the draft via Twilio + log `sms_out` +
    flip the draft to `sent`.
  - `aiAutoBookEnabled` + `intent==="picked_time"` → also insert the
    `appointments` row, move the lead to `Appt Set`, and text a
    confirmation. Honors `STOP` (lead is marked non-contact + tagged
    `[AI]` note). When the same phone matches multiple leads owned by
    the same agent (re-import duplicates), AI handling is **deduped by
    ownerId** — only one auto-reply / appointment per owner per inbound.
- **Draft inbox** (`pages/AiDrafts.tsx`, `routes/aiDrafts.ts`): pending
  drafts list with edit-in-place, one-tap **Send** / **Book** / **Dismiss**.
  `Layout.tsx` renders an "AI Drafts" nav item with a pending-count
  badge that polls every 60s. Send/book/dismiss endpoints atomically
  claim the draft via `UPDATE ... WHERE status='pending' RETURNING` and
  roll the claim back on Twilio failure, so a stale tab or double-click
  cannot send the same SMS or insert the same appointment twice.
- **Settings** (`pages/Settings.tsx`): two toggles wired through
  `PATCH /api/users/me/ai-settings` let the user opt in/out of the
  auto-reply and auto-book behaviors at any time.

## Outbound Messaging Channels — Twilio + SendBlue

Two outbound providers sit behind one unified sender so every code path
(manual SMS, bulk SMS, AI auto-reply, AI auto-book confirmation, AI draft
send) picks the agent's channel consistently.

- **Schema**: `users.default_message_channel` text, default `"twilio"`.
  Surfaced through `PublicProfile.defaultMessageChannel`
  (`"twilio" | "sendblue"`) and edited via the existing
  `PATCH /api/users/me/ai-settings` endpoint.
- **Providers**:
  - `lib/twilioSend.ts` — regular SMS (green bubble). Default for every
    new user.
  - `lib/sendblueSend.ts` — SendBlue API (`sb-api-key-id` /
    `sb-api-secret-key` headers). Sends as iMessage (blue bubble) when
    the recipient is on Apple, otherwise SendBlue auto-downgrades to SMS.
    Requires `SENDBLUE_API_KEY_ID` + `SENDBLUE_API_SECRET_KEY` secrets.
- **Unified sender** (`lib/messageSend.ts#sendMessage`): takes
  `{ to, body, channel }`. When channel is `"sendblue"` (or `"auto"`)
  it tries SendBlue and **falls back to Twilio on failure or when SendBlue
  is not configured** — so the message always goes out as long as one
  provider is set up. Returns `{ success, channel, service, providerId,
  wasDowngraded, fellBackToTwilio, error }`.
- **Channel resolution** (`lib/userChannel.ts#getUserDefaultChannel`):
  loads the saved per-user preference. The `POST /api/sms` route uses
  the explicit `channel` body param if present, otherwise falls back to
  this saved default. Bulk SMS / AI auto-reply / draft send all use the
  saved default. **Inbound replies via SendBlue keep the conversation in
  iMessage** — `routes/sendblue.ts` hardcodes `channel: "sendblue"` for
  any auto-reply / auto-book confirmation it sends back, regardless of
  the agent's saved default.
- **Inbound SendBlue webhook** (`routes/sendblue.ts`,
  `POST /api/sendblue/inbound`): mounted **before** `requireAuth`
  (alongside `twilioRouter`) so SendBlue's server can hit it without a
  Clerk session. Optional shared-secret check via `x-sendblue-token`
  header (env `SENDBLUE_WEBHOOK_TOKEN`) since SendBlue does not sign
  webhooks. Mirrors the Twilio inbound flow: logs `sms_in` activity,
  fires bell notifications, runs the AI classifier, persists an
  `ai_draft_replies` row, and applies the owner's auto-reply /
  auto-book prefs.
- **UI**:
  - `pages/Settings.tsx` — pill toggle picks the default channel
    (blue = iMessage via SendBlue, green = SMS via Twilio).
  - `pages/LeadDetail.tsx` SMS dialog — per-message channel toggle
    (initialized from the saved default, `useEffect` keeps it in sync).
  - Mobile (`app/lead/[id].tsx`) sends with no `channel` so the API
    uses the agent's saved default.
- **OpenAPI** (`lib/api-spec/openapi.yaml`): `SendSmsRequest.channel`
  is an optional `enum [twilio, sendblue, auto]`; `SmsResult` gained
  `channel` / `service` / `wasDowngraded` / `fellBackToTwilio` so the
  client can show "delivered as iMessage" vs "fell back to SMS".

## Team Overrides (`schema/teams.ts`, `lib/overrides.ts`, `routes/teams.ts`, `pages/Team.tsx`, `pages/Home.tsx`)

- **`teams.overridePercent` (real, default 0)** — % of every member's
  annual premium that the team owner earns as override income.
  Editable on the Team page (owner only) via `PATCH /api/teams/:id`.
- **`lead_overrides` table** — one row per (member sale → owner)
  attribution, snapshotting `premiumCents`, `overridePercent`,
  `overrideAmountCents` at sale time so editing the team's override %
  later doesn't rewrite history. Unique on `(leadId, teamId)`,
  indexed on `(ownerUserId, soldAt)`. `cancelledAt` is set (not
  deleted) when the underlying sale is cancelled, and the row is
  deleted when the seller clears the sale entirely.
- **Sale hook** — `PATCH /api/leads/:id/sale` calls
  `applySaleOverrides` / `cancelSaleOverrides` / `clearSaleOverrides`
  in `lib/overrides.ts`. Re-marking sold reuses the same row via
  `onConflictDoUpdate` so flipping sold↔cancelled doesn't pile up
  duplicates.
- **Dashboard** — `GET /api/dashboard/sales` adds `overrideEarned`
  (net), `overrideSold`, `overrideCancelled`, and
  `overridesByTeammate[]` (per-sale breakdown with seller emails
  hydrated from Clerk best-effort). The Home page renders a
  violet-accented "Team Overrides" section conditionally — only when
  the user has at least one override row in the active window — so
  solo agents and members see no extra clutter.

## Sales Dashboard (Home page, `pages/Home.tsx`, `routes/dashboard.ts`)

The signed-in landing page (`/`) is now a sales-roll-up dashboard. The
old kanban moved to `/pipeline`; sidebar gained a Home item at the top.

- **Schema**:
  - `leads.annualPremiumCents` (int) + `leads.soldAt` / `leads.cancelledAt`
    (timestamptz) capture per-policy revenue and the moment the agent
    marked the outcome. `LEAD_STATUSES` was extended with `"cancelled"`.
  - `users.commissionPercent` (real, default 0) — the agent's personal
    cut as a percent (0-100). Surfaced through `PublicProfile`.
- **Endpoints**:
  - `PATCH /api/leads/:id/sale` — body `{ status: "sold"|"cancelled"|null,
    annualPremium?: number }`. Stamps `soldAt` / `cancelledAt`,
    converts dollars → cents, writes a `status_change` activity row.
    Sending `status: null` clears both the status and the recorded
    premium so the dashboard totals decrement immediately.
  - `GET /api/dashboard/sales?period=day|week|month` — returns
    `{ soldCount, cancelledCount, soldPremium, cancelledPremium,
      netPremium, commissionPercent, yourCut, recentSold[],
      periodStart, periodEnd }` for the caller across all visible
    leads (caller + teammates via `getVisibleUserIds`). Each
    `recentSold` entry includes `isMine` so the UI can label teammate
    rows. Period buckets: day = midnight today, week = Monday 00:00,
    month = 1st 00:00 (server local TZ). Optional `start` + `end` ISO
    query params override the bucket and apply an explicit
    `[start, end)` window — used by the calendar/month picker so the
    agent can scroll back through historical months. When a custom
    window is in use the response's `period` field is `"custom"`.
  - `PATCH /api/users/me/commission` — clamps to 0-100 and returns the
    refreshed `PublicProfile`.
- **Mark Sold / Cancelled UX** (`pages/LeadDetail.tsx`): the existing
  Outcome card grew to four buttons (Sold, In Progress, Dead, Cancelled).
  Sold + Cancelled open a small dialog asking for the **annual premium
  in dollars** which the client converts to cents and posts via
  `useMarkLeadSale`. Tapping the active Sold/Cancelled clears it
  without prompting (sends `status: null`). The card also displays the
  recorded premium back to the agent so they can confirm what will roll
  up to the dashboard.
- **Dashboard UI** (`pages/Home.tsx`): period dropdown (Today / This
  Week / This Month, polls every 60s), four KPI tiles (Sold premium,
  Cancellations premium, Net annual premium, Your cut), commission
  editor card with inline save (`updateCommission` in `lib/api-users.ts`),
  and a "Recent Sold & Cancelled" list that links to each lead.
  Cancelled rows render with a leading minus and rose color so the
  net math is obvious at a glance.
- **Historical month browsing**: a calendar popover next to the period
  dropdown (`MonthPickerPopover` inside `Home.tsx`) lets the agent
  pick any month in the past 6 years. Selecting one switches the
  dropdown out for a `◀ April 2025 ▶` stepper so they can flip
  through history without re-opening the calendar; future months are
  disabled. The page sends explicit `start`/`end` ISO timestamps for
  the picked month, polling is suspended (historical data is static),
  and a "Back to live" button returns to the live dropdown view.
- **OpenAPI** (`lib/api-spec/openapi.yaml`): `Lead` gained
  `annualPremiumCents` / `soldAt` / `cancelledAt` and a `"cancelled"`
  status; new `markLeadSale` + `getSalesDashboard` operations and
  `MarkLeadSaleRequest` / `SalesDashboard` / `SalesDashboardEntry`
  schemas. Generated hooks `useMarkLeadSale`, `useGetSalesDashboard`,
  and `getGetSalesDashboardQueryKey` are what the pages consume.

## Activity Analytics (Home page, `routes/dashboard.ts`, `routes/lead_spend.ts`, `routes/activity.ts`)

A second analytics row sits below the Sales tiles on the home dashboard
with its own day/week/month period selector (independent of the sales
period selector — agents often want this month's sales but today's
outreach activity).

- **Schema**:
  - `lead_activity.outcome` (text, nullable) — only set on `call_out`
    rows. Allowed values from `CALL_OUTCOMES`: `contacted`, `voicemail`,
    `no_answer`, `appointment_set`, `wrong_number`. Null = untagged.
  - `lead_spend` table (`id`, `userId`, `weekStart timestamptz`,
    `amountCents int`, timestamps) with `unique(userId, weekStart)` so
    the upsert is one statement. `weekStart` is normalized to Monday
    00:00 of the agent's local ISO week.
- **Endpoints**:
  - `GET /api/dashboard/activity?period=day|week|month` (default week)
    → `{ period, periodStart, periodEnd, leadsContacted, calls
    { total, contacted, voicemail, noAnswer, appointmentSet,
    wrongNumber, untagged }, leadsAdded, spend, costPerLead }`. All
    fields are bucketed to the requested window. `leadsContacted`
    counts *distinct* lead IDs touched by `call_out` OR `sms_out` in
    the window. `spend` is the sum of weekly `lead_spend` rows whose
    week overlaps the window (so day=current week's row, month=every
    week intersecting the month). Cost-per-lead = spend / leadsAdded
    (or 0 when no leads).
  - `GET /api/lead-spend?weekStart=…` and `PUT /api/lead-spend` for the
    weekly editor. PUT accepts `{ weekStart?, amountDollars }`,
    converts to cents, upserts on the unique index. The home editor
    always writes against the current week regardless of which period
    the dashboard is showing.
  - `PATCH /api/leads/:id/activity/:activityId/outcome` body
    `{ outcome }` (or `null` to clear). Validates the row is `call_out`
    and visible to the caller before mutating.
- **UI**:
  - `Home.tsx`'s `<ActivitySection />` renders three cards (Leads
    Contacted, Phone Calls breakdown by outcome, Lead Spend with
    editable dollar input + cost per lead). A day/week/month dropdown
    in the section header re-queries with `?period=…`. Auto-refreshes
    every 60s.
  - `LeadDetail.tsx` activity timeline shows a `<CallOutcomePicker />`
    chip row under each `call_out` row. Tapping the active pill
    toggles it off. On change, invalidates both `["lead-activity",
    leadId]` and the home activity dashboard so numbers update live.
  - `<PostCallPrompt />` (also in `LeadDetail.tsx`) pops automatically
    when a call ends — `LiveCallCoach` fires `onEnded` once when its
    status flips to `"ended"`, the parent closes the coach modal and
    opens the prompt. The prompt asks for an outcome (chip row) and a
    free-text note, then on Save patches the most recent `call_out`
    activity row + posts a note via `/api/leads/:id/notes`. Either
    field is optional; Skip dismisses without writing.

## Messages Inbox (`pages/Messages.tsx`, `routes/messages.ts`)

A dedicated **Messages** sidebar tab gives agents an inbox-style view of
every SMS conversation across all visible leads, instead of having to
open each lead one by one.

- **`GET /api/messages/threads?scope=mine|team`**: returns one row
  per visible lead that has at least one `sms_in` / `sms_out` activity.
  - `scope=team` (default) — caller's leads + every teammate's leads
    they can see, via `getVisibleUserIds`.
  - `scope=mine` — only leads owned by the caller.
  Each row carries `leadName`, `leadPhone`, `leadStage`, `leadOwnerId`,
  `isMine`, `lastMessage`, `lastDirection`, `lastAt`, `messageCount`,
  `inboundCount`. Pulls up to 2000 recent rows and reduces in JS —
  first row per leadId wins. Adequate for current volume; if it ever
  grows we can switch to a SQL `DISTINCT ON (lead_id)`.
- **`GET /api/messages/threads/:leadId`**: SMS-only thread (oldest →
  newest, capped at 500) with the same lead-visibility check as
  `/api/leads/:id/activity`. Returns `{ lead, messages[] }` where each
  message has `direction`, `content`, `createdAt`, `success`.
- **UI** (`pages/Messages.tsx`): two-pane layout. Left: **Mine / Team
  scope toggle** at the top (defaults to Team), then a searchable list
  of threads (filters on name / phone / message body), 30s polling,
  auto-selects the first thread on load. Threads owned by a teammate
  show a small "Teammate" badge in the Team view. Right: chat bubbles
  (out = `bg-primary`, in = `bg-muted`), auto-scroll on new messages,
  composer with the same iMessage / SMS channel toggle as
  `LeadDetail.tsx` (pre-filled from `profile.defaultMessageChannel`,
  ⌘/Ctrl+Enter to send). Uses the existing `useSendSms` hook so the
  unified sender + Twilio fallback applies. Deep-link to the full
  lead via "Open lead →" in the header.
- **Sidebar nav**: added between **Pipeline** and **Appointments**
  (`Layout.tsx` `NAV`), routed at `/messages` in `App.tsx`.
- **API contract**: `lib/api-spec/openapi.yaml` defines
  `listMessageThreads` / `getMessageThread` operations and
  `MessageThread` / `MessageThreadDetail` schemas; the generated
  `useListMessageThreads` / `useGetMessageThread` hooks from
  `@workspace/api-client-react` are what the page consumes (rather
  than `customFetch` directly).

## Google Calendar two-way sync (per-agent OAuth)

Each agent signs into their own Google account; appointments sync
both ways with their personal calendar.

- **Setup**: requires `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`
  secrets (Web OAuth client in Google Cloud Console). The redirect
  URI registered in Google Cloud must be
  `https://<repl-domain>/api/google-calendar/oauth/callback` — when
  publishing to a new domain, add that domain's callback there too.
- **Schema**:
  - `appointments.googleEventId` + `appointments.googleSyncedAt` link
    a CRM row to its Google event.
  - `user_google_calendar` (one row per Clerk userId) stores
    `refreshToken`, cached `accessToken` + `accessTokenExpiresAt`,
    `calendarEmail`, and per-user incremental `syncToken`.
- **OAuth flow** (`lib/googleOAuth.ts`):
  - `POST /api/google-calendar/oauth/url` mints a Google consent URL
    with an HMAC-signed `state` (`userId.ts.hmac`, 10 min TTL, signed
    with `GOOGLE_CLIENT_SECRET`) so CSRF works without server-side
    state.
  - `GET /api/google-calendar/oauth/callback` (mounted *before*
    Clerk's `requireAuth` because Google's redirect has no auth
    header) verifies state, exchanges code, fetches the user's email,
    upserts the row, and redirects to `/appointments?gcal=connected`.
  - `getAccessTokenForUser(userId)` returns a valid bearer, refreshing
    via the stored refresh token when expired.
- **Outgoing (CRM → Google)** in `routes/appointments.ts`:
  `pushAppointment` / `deleteAppointmentFromGoogle` fire in the
  background using the *appointment owner's* tokens. Events carry an
  `extendedProperties.private.appointmentId` tag so the puller skips
  echoes of our own writes.
- **Incoming (Google → CRM)** in `lib/googleCalendar.ts`:
  `pullChangesForAllUsers()` runs every 5 min, iterating every
  connected agent. Per-user `syncToken` for incremental deltas; on a
  410 we clear the token and reseed on the next tick. All-day events
  (birthdays, holidays) are skipped, initial seed bounded to ±90 days
  to avoid recurring-event explosions. Brand-new Google events become
  appointment shells owned by that agent (empty `leadId`).
- **Routes** (`routes/googleCalendar.ts`):
  - `GET /api/google-calendar/status` → `{ configured, connected, email, lastSyncedAt }`.
  - `POST /api/google-calendar/oauth/url` → `{ url }`.
  - `POST /api/google-calendar/sync` → manual pull.
  - `POST /api/google-calendar/disconnect` → revoke at Google + delete row.
- **UI** — `components/GoogleCalendarBanner.tsx` at the top of the
  Appointments page: "Sign in with Google" when not connected,
  "Synced with <email> · Sync now · Disconnect" when connected.
  Reads the `?gcal=…` query param to toast OAuth outcome.
