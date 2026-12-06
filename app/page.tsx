import {
  CheckSquareOffset,
  EnvelopeSimple,
  FileText,
  GithubLogo,
  Intersect,
  LockSimple,
  NotePencil,
  ShieldCheck,
  Users,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { LegalLinks } from "@/components/legal-links";
import { OAuthButtons } from "@/components/oauth-buttons";
import { ThemeToggle } from "@/components/theme-toggle";
import { getCurrentUser, getSignedInHomePath } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: {
    absolute: "Overlap — grounded cold outreach for startup founders",
  },
};

const HOW_IT_WORKS_STEPS = [
  {
    step: "1",
    title: "drop your CV",
    description:
      "paste your resume or upload a PDF, then answer three quick questions.",
    icon: FileText,
    chipClass: "clay-chip-sage",
  },
  {
    step: "2",
    title: "see grounded overlap matches",
    description:
      "review startup founders ranked by shared schools, past companies, stack, or city.",
    icon: Users,
    chipClass: "clay-chip-lilac",
  },
  {
    step: "3",
    title: "send a fact-checked draft yourself",
    description:
      "refine a concise cold note backed by your CV and send it from your own inbox.",
    icon: EnvelopeSimple,
    chipClass: "clay-chip-sky",
  },
] as const;

const FEATURE_CARDS = [
  {
    title: "grounded overlap matches",
    description:
      "matches founders only on verifiable context from your CV and answers, with click-through sources.",
    icon: Intersect,
    chipClass: "clay-chip-sage",
  },
  {
    title: "fact-checked drafts in 3 tones",
    description:
      "switch between short, warm, and bold drafts with sentence checks against your saved facts.",
    icon: NotePencil,
    chipClass: "clay-chip-lilac",
  },
  {
    title: "email confidence",
    description:
      "pattern guesses paired with live DNS MX lookups and honest catch-all limits before you write.",
    icon: ShieldCheck,
    chipClass: "clay-chip-sky",
  },
  {
    title: "follow-up board",
    description:
      "track drafted, sent, and replied notes in one place with day-3 and day-7 follow-up nudges.",
    icon: CheckSquareOffset,
    chipClass: "clay-chip-butter",
  },
] as const;

function LandingShellFallback() {
  return (
    <div className="space-y-8 sm:space-y-10" aria-busy="true">
      <div className="flex items-center justify-between gap-3">
        <div className="clay-pill h-9 w-28 bg-[var(--bg-surface-soft)]" />
        <div className="clay-pill h-10 w-10 sm:w-24 bg-[var(--bg-surface-soft)]" />
      </div>
      <div className="clay-card h-56 p-6 sm:p-10" />
    </div>
  );
}

async function LandingContent() {
  await connection();
  await cookies();
  const user = await getCurrentUser();
  if (user) {
    const destination = await getSignedInHomePath(user.id);
    redirect(destination);
  }

  return (
    <div className="space-y-8 sm:space-y-10">
      <header className="flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2.5">
          <span className="clay-chip-sage inline-flex h-9 w-9 shrink-0 items-center justify-center">
            <Intersect size={18} weight="bold" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold tracking-tight">
            Overlap
          </span>
        </div>

        <ThemeToggle />
      </header>

      <section
        aria-labelledby="hero-heading"
        className="clay-card space-y-6 p-6 sm:p-10"
      >
        <div className="flex items-center gap-3">
          <span className="clay-chip-sage inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <Intersect size={20} weight="bold" aria-hidden="true" />
          </span>
          <h1
            id="hero-heading"
            className="text-3xl font-semibold tracking-tight sm:text-5xl"
          >
            Overlap
          </h1>
        </div>

        <p className="max-w-2xl text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
          finds startup founders you genuinely overlap with, writes a short
          fact-checked cold email grounded in your CV, you send it yourself.
        </p>

        <div className="pt-1">
          <OAuthButtons callbackUrl="/matches" layout="row" />
        </div>
      </section>

      <section aria-labelledby="how-it-works-heading" className="space-y-4">
        <h2
          id="how-it-works-heading"
          className="text-sm font-semibold uppercase tracking-wide text-[var(--text-muted)]"
        >
          how it works
        </h2>

        <ol className="grid gap-4 sm:grid-cols-3">
          {HOW_IT_WORKS_STEPS.map(
            ({ step, title, description, icon: Icon, chipClass }) => (
              <li
                key={step}
                className="clay-card flex flex-col gap-3 p-5 sm:p-6"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`${chipClass} inline-flex h-9 w-9 shrink-0 items-center justify-center`}
                  >
                    <Icon size={18} weight="duotone" aria-hidden="true" />
                  </span>
                  <span className="clay-inset px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-secondary)]">
                    step {step}
                  </span>
                </div>
                <h3 className="text-base font-semibold tracking-tight">
                  {title}
                </h3>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {description}
                </p>
              </li>
            )
          )}
        </ol>
      </section>

      <section aria-labelledby="features-heading" className="space-y-4">
        <h2
          id="features-heading"
          className="text-sm font-semibold uppercase tracking-wide text-[var(--text-muted)]"
        >
          what is inside
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          {FEATURE_CARDS.map(
            ({ title, description, icon: Icon, chipClass }) => (
              <article
                key={title}
                className="clay-card flex items-start gap-4 p-5 sm:p-6"
              >
                <span
                  className={`${chipClass} inline-flex h-10 w-10 shrink-0 items-center justify-center`}
                >
                  <Icon size={20} weight="duotone" aria-hidden="true" />
                </span>
                <div className="min-w-0 space-y-1.5">
                  <h3 className="text-base font-semibold tracking-tight">
                    {title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                    {description}
                  </p>
                </div>
              </article>
            )
          )}
        </div>
      </section>

      <section
        aria-labelledby="privacy-heading"
        className="clay-card-soft flex items-start gap-3.5 p-5 sm:p-6"
      >
        <span className="clay-chip-peach inline-flex h-9 w-9 shrink-0 items-center justify-center">
          <LockSimple size={18} weight="duotone" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <h2 id="privacy-heading" className="text-sm font-semibold">
            your outreach stays yours
          </h2>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            we never email founders for you; test send only goes to your own
            inbox; your CV stays in your account.
          </p>
        </div>
      </section>

      <footer className="flex flex-col items-center justify-between gap-4 border-t border-[var(--border-clay)] pt-6 sm:flex-row">
        <LegalLinks />

        <div className="flex flex-wrap items-center justify-center gap-3">
          <a
            href="https://github.com/hardikguptaofficialgit/overlap"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Overlap GitHub repository"
            className="clay-btn-secondary clay-focus inline-flex h-10 items-center gap-2 px-3.5 text-sm font-medium"
          >
            <GithubLogo size={17} weight="bold" aria-hidden="true" />
            <span>GitHub</span>
          </a>
        </div>
      </footer>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<LandingShellFallback />}>
      <LandingContent />
    </Suspense>
  );
}
