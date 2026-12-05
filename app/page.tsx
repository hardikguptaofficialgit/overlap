import {
  ArrowRight,
  EnvelopeSimple,
  FileText,
  Intersect,
  Users,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: {
    absolute: "Overlap — Cold outreach for Indian startups",
  },
};

const WORKFLOW_STEPS = [
  {
    title: "Add background",
    description: "Drop in your CV and answer three quick questions about what you want to build.",
    href: "/start",
    icon: FileText,
  },
  {
    title: "Spot overlap",
    description: "Review founders at Indian startups ranked by real shared context.",
    href: "/matches",
    icon: Users,
  },
  {
    title: "Draft & track",
    description: "Refine concise cold notes and keep every follow-up in one place.",
    href: "/emails",
    icon: EnvelopeSimple,
  },
] as const;

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="clay-card p-7 sm:p-10">
        <div className="clay-chip-sage mb-5 inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold tracking-wide uppercase">
          <Intersect size={15} weight="bold" aria-hidden="true" />
          <span>Thoughtful cold outreach</span>
        </div>

        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Overlap
        </h1>

        <p className="mt-4 max-w-2xl text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
          Cold-email founders at Indian startups you would actually want to work
          at, grounded in the skills, projects, and problems you genuinely share.
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link
            href="/start"
            className="clay-btn-primary clay-focus inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold"
          >
            <span>Add your background</span>
            <ArrowRight size={17} weight="bold" aria-hidden="true" />
          </Link>

          <Link
            href="/matches"
            className="clay-btn-secondary clay-focus inline-flex items-center gap-2 px-5 py-3 text-sm font-medium"
          >
            <span>View matches</span>
          </Link>
        </div>
      </section>

      <section className="grid gap-5 sm:grid-cols-3">
        {WORKFLOW_STEPS.map(({ title, description, href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="clay-card clay-focus group flex flex-col justify-between p-6 transition-transform hover:-translate-y-0.5"
          >
            <div>
              <span className="clay-chip-lilac inline-flex h-10 w-10 items-center justify-center">
                <Icon size={20} weight="duotone" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-semibold tracking-tight">
                {title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                {description}
              </p>
            </div>
            <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <span>Open</span>
              <ArrowRight size={14} weight="bold" aria-hidden="true" />
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}
