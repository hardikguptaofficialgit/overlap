# Overlap

Overlap is a cold-emailing tool for reaching out to founders at Indian startups you would want to work at, built around genuine shared background and context. This project is a take-home build and is not a Mapped clone.

Milestone 1 includes the Next.js App Router scaffold, claymorphism design system (light and `#000` dark mode), shared shell, and placeholder routes (`/`, `/background`, `/people`, `/people/[id]`, `/emails`, `/track`).

## Getting Started

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Build for production:

```bash
npm run build
```

## Data

`data/startups.json` contains a sample of 45 India-based startups and their founders compiled from public knowledge. Every founder record is flagged `"verified": false`, and no email addresses are stored (`"email": null`, `"emailConfidence": "unknown"`). Verify details directly on each company's site before any outreach.

Runtime user state (profile, facts, matches, drafts, outreach events) is stored locally as JSON under `.data/` (gitignored), with a Drizzle PostgreSQL schema ready in `lib/schema.ts` for future Neon integration.

To extend `data/startups.json`, add a startup entry with unique slug IDs for the company and each founder, link every founder via `"companyId"`, keep `"verified": false` and `"email": null` for unverified records, update `meta.count`, and validate with:

```bash
npm run validate:data
```

Run extraction unit tests:

```bash
npm test
```

## Background Flow & CV Parsing

The `/background` page lets you build a single-user demo profile without external AI APIs or API keys:

1. **Upload a PDF or paste CV text** (or click **Try sample CV** to load a fictional student profile). `POST /api/parse-cv` accepts `.pdf` uploads up to 4 MB and extracts plain text in memory using `unpdf`. **Uploaded CV PDF files are never stored on disk or in the database** — only the extracted plain text and structured facts are returned.
2. **Add short-answer context** (hometown, college city, outside-class activities, interests, and target startup sectors from `data/startups.json`).
3. **Deterministic extraction**: `lib/extract.ts` runs rule-based and dictionary-based extraction (education institutions, experience/startup companies, ~125 boundary-safe tech/product skills, locations, and interests) with zero network or LLM calls.
4. **Review & persist**: Edit facts inline, remove items, or add custom facts in the **What we read** panel. Saving calls `PUT /api/profile` (and individual chip edits/adds/removals after saving use `POST /api/profile/facts`), persisting the demo profile and facts under `.data/profile.json` and `.data/facts.json` so reloads keep your state.

## Environment Variables & Secrets

Future milestones will introduce environment variables (for example, database URLs or email provider keys). Keep all `.env*` files, API keys, and secrets out of git — `.env*` is ignored in `.gitignore`.
