import { ArrowLeft, ShieldCheck } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { LegalLinks } from "@/components/legal-links";

export const metadata: Metadata = {
  title: "Privacy",
  description: "How Overlap handles your sign-in details, CV data, and emails.",
};

const PRIVACY_SECTIONS = [
  {
    title: "What we store when you sign in",
    body: "Signing in with Google or GitHub stores your name, email address, and avatar so Overlap can keep your workspace scoped to your account.",
  },
  {
    title: "Your background, drafts, and board",
    body: "Your CV text, extracted facts, founder matches, email drafts, and follow-up board entries are saved in Postgres (Neon) under your account.",
  },
  {
    title: "How emails work",
    body: "Overlap never sends emails to founders for you. When you click Send test to me, Resend delivers a single test email only to your own signed-in email address.",
  },
  {
    title: "Founder email estimates",
    body: "Founder email guesses are pattern-based with a DNS MX check. Overlap does not scrape private data.",
  },
  {
    title: "No tracking or ads",
    body: "There is no ad tracking, no third-party analytics, and no selling or sharing of your data.",
  },
  {
    title: "Delete your data or get in touch",
    body: "To request deletion of your account and stored records, or to ask any privacy question, email hardikgupta8792@gmail.com.",
  },
] as const;

export default function PrivacyPage() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <Link
          href="/"
          className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold"
        >
          <ArrowLeft size={14} weight="bold" aria-hidden="true" />
          <span>Back</span>
        </Link>
      </div>

      <article className="clay-card space-y-6 p-6 sm:p-9">
        <header className="space-y-3">
          <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
            <ShieldCheck size={14} weight="bold" aria-hidden="true" />
            <span>Privacy</span>
          </span>
          <h1 className="text-3xl font-semibold tracking-tight">
            Privacy Policy
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Last updated 6 Dec 2026
          </p>
        </header>

        <div className="space-y-4">
          {PRIVACY_SECTIONS.map((section) => (
            <section
              key={section.title}
              className="clay-card-soft space-y-1.5 p-4 sm:p-5"
            >
              <h2 className="text-sm font-semibold text-[var(--text-primary)] sm:text-base">
                {section.title}
              </h2>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                {section.body}
              </p>
            </section>
          ))}
        </div>

        <footer className="flex flex-col items-center justify-between gap-3 border-t border-[var(--border-clay)] pt-4 sm:flex-row">
          <p className="text-xs text-[var(--text-muted)]">
            Contact:{" "}
            <a
              href="mailto:hardikgupta8792@gmail.com"
              className="clay-focus inline-flex min-h-10 items-center rounded px-1 underline underline-offset-4 hover:text-[var(--text-primary)]"
            >
              hardikgupta8792@gmail.com
            </a>
          </p>
          <LegalLinks />
        </footer>
      </article>
    </div>
  );
}
