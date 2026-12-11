import { BookOpen, GithubLogo, LockSimple } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  FeaturesSection,
  HowItWorksSection,
} from "@/components/landing-cards";
import { LandingNav } from "@/components/landing-nav";
import { LegalLinks } from "@/components/legal-links";
import { OAuthButtons } from "@/components/oauth-buttons";
import { getCurrentUser, getSignedInHomePath } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: {
    absolute: "Overlap — grounded cold outreach for startup founders",
  },
};

function LandingShellFallback() {
  return (
    <div aria-busy="true">
      <div className="-mt-5 pt-2 pb-2 sm:-mt-6 sm:pt-3 sm:pb-2.5">
        <div className="flex h-14 items-center justify-between gap-3 rounded-2xl border border-[var(--border-clay)] bg-[var(--bg-page)] px-3.5 shadow-[var(--shadow-clay-pill)] sm:h-16 sm:px-5">
          <div className="clay-pill h-8 w-28 bg-[var(--bg-surface-soft)]" />
          <div className="clay-pill h-11 w-11 bg-[var(--bg-surface-soft)] md:w-36" />
        </div>
      </div>
      <div className="mt-6 space-y-12 sm:mt-8 sm:space-y-16">
        <div className="clay-card h-72 p-6 sm:p-10" />
      </div>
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
    <div>
      <LandingNav />

      <div className="mt-6 space-y-12 sm:mt-8 sm:space-y-16">
        <section
          aria-labelledby="hero-heading"
          className="clay-card space-y-6 p-6 sm:space-y-7 sm:p-10 lg:p-12"
        >
          <h1
            id="hero-heading"
            className="max-w-3xl text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl lg:text-6xl"
          >
            Cold emails backed by shared context.
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
            Drop your CV to find startup founders with shared context, then
            draft a fact-checked note you send yourself.
          </p>

          <div className="space-y-3 pt-1">
            <OAuthButtons callbackUrl="/matches" layout="row" />
            <p className="text-sm text-[var(--text-secondary)]">
              Free to use. We never email founders for you.
            </p>
          </div>
        </section>

        <HowItWorksSection />

        <FeaturesSection />

        <section
          id="privacy"
          aria-labelledby="privacy-heading"
          className="scroll-mt-24"
        >
          <div className="clay-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-5 sm:p-6">
            <span className="clay-chip-peach inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl!">
              <LockSimple size={22} weight="duotone" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1.5">
              <h2
                id="privacy-heading"
                className="scroll-mt-24 text-lg font-semibold tracking-tight text-[var(--text-primary)]"
              >
                Your outreach stays yours
              </h2>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
                We never email founders for you; test sends only go to your own
                inbox, and your CV stays in your account.
              </p>
            </div>
          </div>
        </section>

        <footer className="flex flex-col items-center justify-between gap-4 border-t border-[var(--border-clay)] pt-8 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row">
          <LegalLinks />

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/docs/mcp"
              className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm font-medium"
            >
              <BookOpen size={17} weight="bold" aria-hidden="true" />
              <span>MCP docs</span>
            </Link>
            <a
              href="https://github.com/hardikguptaofficialgit/overlap"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Overlap GitHub repository"
              className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm font-medium"
            >
              <GithubLogo size={17} weight="bold" aria-hidden="true" />
              <span>GitHub</span>
            </a>
          </div>
        </footer>
      </div>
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
