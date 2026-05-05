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

## Real-Time AI Call Coach (Twilio + OpenAI)

The api-server runs an HTTP + WebSocket hybrid (`http.createServer` + `ws`).

- **Twilio Media Streams** connect to `wss://<host>/api/twilio/media`. The session UUID is passed via `<Stream><Parameter name="sessionId" value="..." /></Stream>` in the bridged-call TwiML.
- **`lib/coach.ts`** owns one `CallCoach` per active call: buffers μ-law audio per leg, flushes every 3s through `gpt-4o-mini-transcribe`, runs an `gpt-5.4` coaching prompt every 8s, broadcasts to SSE subscribers, and persists transcript + suggestions to `call_sessions`.
- **`lib/audio.ts`** decodes μ-law → PCM16 and builds a WAV header for upload to OpenAI.
- **Frontend** uses `EventSource` (cookies via Clerk session) to stream into `LiveCallCoach.tsx`.
- **Scripts library** (`call_scripts` table): personal or team-shared. Upload `.txt`/`.pdf`/`.docx` via `mammoth`/`pdf-parse`, or paste directly.
