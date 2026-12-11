import { ArrowLeft, FileText } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { LegalLinks } from "@/components/legal-links";

export const metadata: Metadata = {
  title: "Terms",
  description: "Plain terms for using Overlap.",
};

const TERMS_SECTIONS = [
  {
    title: "Your own outreach only",
    body: "Use Overlap only to research and write your own personal cold outreach to startup founders.",
  },
  {
    title: "Do not spam",
    body: "Do not use Overlap or the startup directory for bulk blasts, automated scraping, or unsolicited spam.",
  },
  {
    title: "Your responsibility",
    body: "Overlap never sends emails to founders on your behalf. You are responsible for reviewing every draft and for any emails you send from your own inbox.",
  },
  {
    title: "Provided as-is",
    body: "Overlap is provided as-is without warranties of any kind. Features, startup records, and availability may change at any time.",
  },
  {
    title: "Contact",
    body: "Questions about these terms? Email hardikgupta8792@gmail.com.",
  },
] as const;

export default function TermsPage() {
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
          <span className="clay-chip-lilac inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
            <FileText size={14} weight="bold" aria-hidden="true" />
            <span>Terms</span>
          </span>
          <h1 className="text-3xl font-semibold tracking-tight">
            Terms of Use
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Last updated 6 Dec 2026
          </p>
        </header>

        <div className="space-y-4">
          {TERMS_SECTIONS.map((section) => (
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
