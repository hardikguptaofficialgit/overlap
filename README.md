# Overlap

Overlap is a cold-emailing tool for reaching out to founders at Indian startups you would want to work at, built around genuine shared background and context. This project is a take-home build and is not a Mapped clone.

## Getting Started

Install dependencies:

```bash
npm install
```

Run the development server (works with zero environment variables set):

```bash
npm run dev
```

Build for production:

```bash
npm run build
```

## Authentication & Session Strategy

Overlap uses **Auth.js v5** (`next-auth@beta`) with optional Google and GitHub OAuth providers, plus a local-only dev sign-in option for testing.

### Providers & Environment Variables

Copy `.env.example` to `.env.local` (`.env*` is gitignored except `.env.example`):

1. **Generate `AUTH_SECRET`**:
   ```bash
   npx auth secret
   # or:
   openssl rand -base64 32
   ```
2. **Google OAuth** (`AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`):
   - Open Google Cloud Console → **APIs & Services** → **Credentials** → **Create Credentials** → **OAuth client ID** (Web application).
   - Add authorized redirect URIs:
     - Local: `http://localhost:3000/api/auth/callback/google`
     - Production: `https://<your-vercel-domain>/api/auth/callback/google`
3. **GitHub OAuth** (`AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`):
   - Open GitHub **Settings** → **Developer settings** → **OAuth Apps** → **New OAuth App**.
   - Set Authorization callback URL:
     - Local: `http://localhost:3000/api/auth/callback/github`
     - Production: `https://<your-vercel-domain>/api/auth/callback/github`

Providers are only registered and shown on `/sign-in` when both their ID and secret env vars are set. When none are set, `/sign-in` displays a calm notice and the app continues to build and run cleanly.

### Dev-Only Sign-In (`ALLOW_DEV_LOGIN`)

For local testing without OAuth credentials, set `ALLOW_DEV_LOGIN=true` and `AUTH_SECRET` in your shell or `.env.local`. This registers an email-only **Dev sign-in** Credentials provider **only when `NODE_ENV !== "production"` AND `ALLOW_DEV_LOGIN === "true"`** — it cannot be enabled in production builds/runtime (`next start`).

### Session & Adapter Architecture

- **JWT session cookie + Adapter persistence**: Overlap configures `session: { strategy: "jwt" }` in `lib/auth/index.ts` while still passing the Auth.js adapter (`lib/auth/adapter.ts`) to persist OAuth users and linked accounts. Using JWT session cookies allows `proxy.ts` (Next 16 route guard) to validate sessions without database queries on every request and is required by Auth.js v5 for the dev Credentials provider.
- **Adapter factory (`lib/auth/adapter.ts`)**: `getAuthAdapter()` returns `@auth/drizzle-adapter` backed by PostgreSQL tables in `lib/schema.ts` (`user`, `account`, `session`, `verificationToken`) when `DATABASE_URL` is set, and a file-backed Auth.js adapter storing JSON under `.data/auth/` otherwise.
- **Route protection & defense in depth**: `proxy.ts` protects `/background`, `/people`, `/companies`, `/emails`, `/track`, and `/api/*` (except `/api/auth/*`), redirecting unauthenticated pages to `/sign-in?callbackUrl=...` and returning `401` JSON on unauthenticated API calls. Every protected Server Component and API Route Handler also enforces `requireUser()` / `requireApiUser()` from `lib/auth/session.ts`.

## Data & Per-User Scoping

`data/startups.json` contains a global, read-only sample of 45 India-based startups and their founders compiled from public knowledge. Every founder record is flagged `"verified": false`, and no email addresses are stored (`"email": null`, `"emailConfidence": "unknown"`). Verify details directly on each company's site before any outreach.

Runtime user state (profile, facts, matches, drafts, outreach events) is strictly scoped by `userId` and stored locally under `.data/users/<userId>/` (gitignored), with a Drizzle PostgreSQL schema in `lib/schema.ts` (with foreign keys to `user.id` and `onDelete: "cascade"`) ready for Neon/PostgreSQL.

Validate the startup dataset:

```bash
npm run validate:data
```

Run unit tests:

```bash
npm test
```

## Background Flow & CV Parsing

The `/background` page lets each signed-in user build their own profile without external AI APIs:

1. **Upload a PDF or paste CV text** (or click **Try sample CV** to load a fictional student profile). `POST /api/parse-cv` is rate-limited per user, validates inputs with Zod, accepts `.pdf` uploads up to 4 MB, and extracts plain text in memory using `unpdf`. **Uploaded CV PDF files are never stored on disk or in the database** — only the extracted plain text and structured facts are returned.
2. **Add short-answer context** (hometown, college city, outside-class activities, interests, and target startup sectors from `data/startups.json`).
3. **Deterministic extraction**: `lib/extract.ts` runs rule-based and dictionary-based extraction with zero network or LLM calls.
4. **Review & persist**: Edit facts inline, remove items, or add custom facts in the **What we read** panel. Saving calls `PUT /api/profile` (and chip edits/adds/removals use `POST /api/profile/facts`), persisting data under `.data/users/<userId>/`.

## Draft Generation, Fact-Check & Optional Gemini LLM (`GEMINI_API_KEY`)

Drafting on `/emails/[draftId]` works out of the box with zero API keys using deterministic, India-appropriate templates (`lib/draft/template.ts`) in three tones (`Short`, `Warm`, `Bold`).

- **Allowed-facts boundary (`lib/draft/facts.ts`)**: Only structured profile facts and public founder/company fields (`Your CV`, `Your answers`, `Company site / public info`) are eligible for drafts. Raw CV text and private account fields are never sent to any model.
- **Optional `GEMINI_API_KEY` (`lib/draft/llm.ts`)**: Set a free-tier Google AI Studio `GEMINI_API_KEY` in `.env.local` to enable Gemini phrasing via the Gemini REST API (8-second timeout, strict JSON + Zod validation, `factIds[]` verification). On any error, timeout, or invalid/ungrounded output, the route silently falls back to the deterministic template and reports `{ engine: "template" | "gemini" }`.
- **Fact-check & word-level diff (`lib/draft/factcheck.ts`, `lib/draft/diff.ts`)**: Every sentence is checked against the allowed facts set (either via cited `factIds[]` or explicit entity verification for user-edited text) and compared word-by-word against the generated version using an LCS diff.
