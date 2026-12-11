# Overlap

Overlap is a cold-emailing tool for reaching out to founders at Indian startups you would want to work at, built around genuine shared background, public "Why now" signals, grounded email drafts, and follow-up tracking. This project is a take-home build and is not a Mapped clone.

## Setup

Install dependencies:

```bash
npm install
```

Run the development server (builds and runs with **zero environment variables** set):

```bash
npm run dev
```

Build and run in production mode:

```bash
npm run build
npm run start
```

## Environment Variables

Copy `.env.example` to `.env.local` (`.env*` is gitignored except `.env.example`):

- `AUTH_SECRET`: Required by Auth.js v5 to sign session cookies (`npx auth secret` or `openssl rand -base64 32`).
- `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`: Optional Google OAuth credentials (provider is hidden unless both are set; callback URL `http://localhost:3000/api/auth/callback/google`).
- `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`: Optional GitHub OAuth credentials (provider is hidden unless both are set; callback URL `http://localhost:3000/api/auth/callback/github`).
- `ALLOW_DEV_LOGIN`: Set `ALLOW_DEV_LOGIN=true` alongside `AUTH_SECRET` for local-only email sign-in. Active **only when `NODE_ENV !== "production"` AND `ALLOW_DEV_LOGIN === "true"`** — never enabled in production builds (`next start`).
- `DATABASE_URL`: Optional PostgreSQL connection string (uses local `.data/` JSON store when unset).
- `GEMINI_API_KEY`: Optional Google AI Studio key for draft phrasing (tried first with a 4s timeout).
- `META_LLAMA_API_KEY`: Optional Meta Model API key (`LLM_<id>_<secret>`) used as the fast fallback engine when Gemini is unset, times out, or fails.
- `META_MODEL`: Optional Meta model override (defaults to `muse-ember-1.0`).
- `RESEND_API_KEY`: Optional Resend API key for self-only test sending (see **Test Send** below).
- `RESEND_FROM`: Optional sender address (defaults to `Overlap <onboarding@resend.dev>`).
- `GMAIL_DAILY_CAP`: Optional per-user daily Gmail send cap per `Asia/Kolkata` calendar day (defaults to `20`).
- `OVERLAP_FAKE_GOOGLE`: Dev-only fake Google transport (`true`) for testing Gmail send, reply sync, and Google Calendar locally without OAuth credentials. Active **only when `NODE_ENV !== "production"` AND `OVERLAP_FAKE_GOOGLE === "true"`**.

## AI engines

Draft generation (`lib/draft/llm.ts`) runs a three-step fallback chain: Gemini 2.5 Flash first (`4s` timeout), then Meta Muse (`muse-ember-1.0`, configurable via `META_MODEL`) via `api.meta.ai`, then the deterministic template (`lib/draft/template.ts`). Any network error, non-2xx response, timeout, invalid JSON, schema failure, or grounding mismatch switches to the next engine immediately, and every AI draft is zod-validated and fact-checked against your saved facts.

## Test Send

- **Env vars**: Set `RESEND_API_KEY` (and optionally `RESEND_FROM`, which defaults to `Overlap <onboarding@resend.dev>`) in `.env.local`. When `RESEND_API_KEY` is unset, the draft editor disables **Send test to me** and `POST /api/drafts/[id]/send` returns `503 SEND_NOT_CONFIGURED`.
- **Server-enforced self-only**: `lib/email/send-test.ts` always passes the signed-in `session.user.email` as `testEmail` to `assertCanSend({ userId, to, testEmail })` (`lib/guards/send-guard.ts`) before any Resend call. Any differing `to` address returns `403 SEND_RESTRICTED_TO_SELF` and never calls Resend.
- **Board updates automatically**: On a successful send, `POST /api/drafts/[id]/send` marks the draft `sent`, saves `sentAt` and `providerMessageId`, and logs a `sent` `OutreachEvent` so the card moves to **Sent** on `/track`.
- **Unit tests**: Run `npm test` (uses `node:test` with a mocked Resend client; requires zero environment variables).

## Gmail Send & Reply Tracking

Overlap supports sending personalized cold emails from the user's own Gmail account (`lib/integrations/google.ts`, `lib/email/gmail.ts`, `lib/email/send-policy.ts`) and checking threads for replies (`lib/email/reply-sync.ts`) using incremental OAuth consent separate from sign-in.

- **Incremental consent & encrypted tokens**: Connecting Gmail at `/settings` requests `openid`, `email`, `https://www.googleapis.com/auth/gmail.send`, and `https://www.googleapis.com/auth/gmail.metadata` with `access_type=offline` and `prompt=consent`. Access and refresh tokens are encrypted at rest with AES-256-GCM using a key derived from `AUTH_SECRET` via HKDF, and refresh automatically when fewer than 60 seconds remain (`invalid_grant` / `401` marks the connection `revoked`).
- **Send guards & limits**: `POST /api/drafts/[id]/gmail-send` requires explicit `confirm: true` and an `idempotencyKey`, blocks exact emails and `@domain` entries on the per-user do-not-contact list (`/api/dnc`), enforces `GMAIL_DAILY_CAP` (default `20` per `Asia/Kolkata` day), rate limits to `5/min`, and rejects drafts with unsupported fact-check sentences (`422`).
- **Reply sync & opt-in opens**: `/track` syncs thread metadata (`From`, `Date`) via `POST /api/track/sync` (`1/30s` rate limit) and moves threads with external replies after send to **Replied**. Open tracking (`/api/t/o/[token]`) is opt-in and off by default in `/settings`; Gmail image proxies and privacy protections make open counts approximate.

### Required Google Cloud Setup

1. In [Google Cloud Console](https://console.cloud.google.com/), select your project and enable both the **Gmail API** and the **Google Calendar API** (`APIs & Services` → `Library` → enable `Gmail API` and `Google Calendar API`).
2. Under **Google Auth Platform / OAuth consent screen** → **Data Access (Scopes)**, add:
   - `openid`
   - `email`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/gmail.metadata`
   - `https://www.googleapis.com/auth/calendar.events`
3. Under **Clients** (OAuth 2.0 Web Client `AUTH_GOOGLE_ID`), add the **Authorized redirect URIs** for both local development and production:
   - `http://localhost:3000/api/integrations/google/callback`
   - `https://<your-production-domain>/api/integrations/google/callback`
4. Set `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_SECRET`, and optionally `GMAIL_DAILY_CAP=20` in `.env.local` (and production environment settings).

## Follow-up Tasks & Google Calendar

- **Automatic tasks (`lib/tasks/tasks.ts`)**: Moving a draft to **Sent** (via Gmail or manually on `/track`) idempotently creates open Day-3 and Day-7 follow-up tasks scheduled for `10:00 Asia/Kolkata`. Moving the card to **Replied** cancels open follow-up tasks (and removes synced Calendar events).
- **Tasks & upcoming events (`/tasks`)**: View **Overdue**, **Today**, **Upcoming**, and **Done** tasks, edit due dates, toggle completion, add custom reminders, and inspect **Your calendar, next 14 days** (`GET /api/calendar/events`).
- **Calendar sync (`lib/integrations/calendar.ts`)**: `POST /api/tasks/[id]/calendar` creates a 15-minute event on the primary calendar (`10:00 Asia/Kolkata` default) with a 10-minute popup reminder and `extendedProperties.private.overlapTaskId` (updating idempotently if `calendarEventId` exists). Toggle **Auto-add follow-up tasks to Calendar** (`autoCalendar`, off by default) in `/settings`.

## Authentication & Per-User Scoping

- **Auth.js v5 (`lib/auth/index.ts`, `lib/auth/adapter.ts`)**: Uses JWT session cookies (`strategy: "jwt"`) paired with an Auth.js adapter (`@auth/drizzle-adapter` when `DATABASE_URL` is set, or file-backed JSON under `.data/auth/`). JWT cookies verify in Next 16 `proxy.ts` with zero DB round trips and support the local-only `dev-credentials` provider, while OAuth users and linked accounts persist in the adapter. Expired or invalid cookies fail closed as signed out.
- **Verified-email account linking (`lib/auth/linking.ts`)**: Signing in with Google and GitHub using the same verified email links to one user account safely (`allowDangerousEmailAccountLinking: true` paired with a strict `signIn` callback). Google requires `profile.email_verified === true`; GitHub requests `read:user user:email`, reads `https://api.github.com/user/emails` with the access token, fills `profile.email` from the verified primary email when `profile.email` is null, and rejects unverified or missing emails with `/sign-in?error=OAuthAccountNotLinked`.
- **Open-redirect protection & error mapping (`lib/auth/callback.ts`, `lib/auth/errors.ts`)**: `sanitizeCallbackUrl` allows only same-origin relative paths starting with a single `/` (or absolute URLs matching `AUTH_URL`/request origin, stripped to path) and defaults to `/matches`. Auth.js `pages.signIn` and `pages.error` both point to `/sign-in`, mapping Auth.js error codes to friendly alerts.
- **Default-deny gating (`proxy.ts`, `lib/auth/gating.ts`)**: Public when signed out: `/`, `/sign-in` (`/signin` redirects to `/sign-in` preserving query), `/privacy`, `/terms`, static assets, and `/api/auth/*`. Every other page redirects to `/sign-in?callbackUrl=...` and every non-auth `/api/*` returns `401` JSON `UNAUTHORIZED`. Signed-in visitors on `/` or `/sign-in` are redirected by the server page to `/matches` (or `/start` if onboarding is incomplete). Every Server Component and Route Handler also enforces `requireUser()` / `requireApiUser()`.
- **Host trust**: Honors `AUTH_TRUST_HOST`, `VERCEL`, and `AUTH_URL` without hardcoded origins.
- **Strict user scoping**: Profiles, extracted facts, matches, drafts, and outreach board events are stored per `userId` under `.data/users/<userId>/` (gitignored) locally, or in PostgreSQL via `DrizzleOverlapStore` when `DATABASE_URL` is set (`lib/schema.ts`).

## Production database

When `DATABASE_URL` is set, Overlap persists Auth.js records (`user`, `account`, `session`, `verificationToken`), user data (`profiles`, `facts`, `matches`, `drafts`, `outreach_events`), and sliding-window rate limits (`rate_limits`) in PostgreSQL via Drizzle ORM (`pg` Pool, max 5 connections, lazy connect). The read-only startup/founder catalog (`data/startups.json`) is bundled and never writes to disk.

- **Env vars**: Set `DATABASE_URL` (and optionally `TEST_DATABASE_URL` to run the Drizzle contract suite in `lib/store/contract.test.ts`).
- **Apply migrations**:

```bash
npm run db:migrate
```

Both `db:generate` and `db:migrate` load `.env.local` automatically when present.

## Demo Flow

1. **Sign in** (`/sign-in`): Sign in with Google, GitHub, or local **Dev sign-in** (`ALLOW_DEV_LOGIN=true` in dev mode).
2. **Add background** (`/start`): Upload a PDF CV (parsed in memory via `unpdf`, never saved to disk) or click **Try sample CV**, answer three short questions, and review extracted facts (`lib/extract.ts`).
3. **Explore matches & signals** (`/matches`, `/companies`): Review founders ranked by deterministic overlap (`lib/match.ts`), inspect source chips and **Why now** signal popovers (`lib/whynow.ts`), filter via progressive disclosure (**Filters** for stage, city, domain, hiring signal, recent funding), or jump anywhere via **Cmd-K / Ctrl-K** (**Search ⌘K** over `GET /api/search-index`).
4. **Draft & fact-check** (`/emails/[draftId]`): Generate in `Short`, `Warm`, or `Bold` tone, regenerate phrasing, inspect sentence-level fact-checking (`lib/draft/factcheck.ts`) and word-level LCS diffs (`lib/draft/diff.ts`), and inspect pattern email confidence (`lib/email/confidence.ts`).
5. **Track outreach** (`/track`): Manage cards across **Drafted**, **Sent**, and **Replied** with Day-3 and Day-7 follow-up nudges (`lib/outreach/board.ts`) and one-click low-pressure follow-up drafts.

## Design & UX Rules

- **Claymorphism**: Soft raised and inset bevel shadows, rounded surfaces, matte light and pure `#000` dark themes via the header toggle, and muted pastel accents. Zero glow, zero gradients, and icons strictly from `@phosphor-icons/react`.
- **Progressive disclosure & accessibility**: One primary action per screen, max 5 header navigation items, advanced controls (tones, diffs, fact-check details, profile editor, filters, signal sources) tucked inside popovers/drawers/tabs, full keyboard navigation, visible focus rings, `prefers-reduced-motion` support, and responsive layouts down to `375px`.

## Data Honesty Note

- `data/startups.json` contains a curated sample of 45 India-based startups and 88 founders compiled from public knowledge.
- **Unverified records & signals**: Every founder record is flagged `"verified": false` with `"email": null` and `"emailConfidence": "unknown"`. Company `signals` (`funding`, `hiring`, `news`) and `signalsCheckedAt` in `meta` are also unverified public signals and must be verified directly at each source URL before outreach.
- **Email confidence limits**: `GET /api/people/[id]/email-confidence` checks real DNS MX / A records and scores common address patterns honestly (`0–100`), never probes SMTP, never detects catch-all mailboxes, and never marks pattern guesses as verified.

## Scripts

- `npm run dev` — Start the Next.js development server.
- `npm run build` — Build the production Next.js bundle.
- `npm run start` — Start the production server.
- `npm test` — Run all unit and integration tests via `tsx --test`.
- `npm run lint` — Run ESLint across the repository.
- `npm run validate:data` — Validate `data/startups.json` (structure, slugs, `YYYY-MM` signal dates, URLs, and zero email addresses).
- `npm run smoke` — Run the end-to-end smoke flow against a running dev server (`ALLOW_DEV_LOGIN=true AUTH_SECRET=testsecret npm run dev`) covering dev sign-in, profile creation, match refresh, search index & filters, drafting, fact-checking, mock-free email confidence, outreach board transitions, and per-user isolation, printing `PASS` / `FAIL` per step.
