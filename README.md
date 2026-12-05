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

## Environment Variables & Secrets

Future milestones will introduce environment variables (for example, database URLs or email provider keys). Keep all `.env*` files, API keys, and secrets out of git — `.env*` is ignored in `.gitignore`.
