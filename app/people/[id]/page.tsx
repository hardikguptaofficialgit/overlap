import {
  ArrowLeft,
  Briefcase,
  Buildings,
  EnvelopeSimple,
  Intersect,
  MapPin,
  UserCircle,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { PLACEHOLDER_PEOPLE } from "@/lib/placeholders";

export function generateStaticParams() {
  return PLACEHOLDER_PEOPLE.map((person) => ({ id: person.id }));
}

async function PersonProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const person =
    PLACEHOLDER_PEOPLE.find((item) => item.id === id) ?? PLACEHOLDER_PEOPLE[0];

  return (
    <div className="space-y-6">
      <section className="clay-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="clay-chip-lilac inline-flex h-10 w-10 items-center justify-center">
                <UserCircle size={22} weight="duotone" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {person.name}
                </h1>
                <p className="text-sm text-[var(--text-secondary)]">
                  {person.role} at {person.company}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
              <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-[var(--text-secondary)]">
                <Buildings size={14} weight="duotone" aria-hidden="true" />
                <span>{person.stage}</span>
              </span>
              <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-[var(--text-secondary)]">
                <MapPin size={14} weight="duotone" aria-hidden="true" />
                <span>{person.city}</span>
              </span>
              <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 font-medium">
                <Intersect size={14} weight="bold" aria-hidden="true" />
                <span>{person.reason}</span>
              </span>
            </div>
          </div>

          <Link
            href="/emails"
            className="clay-btn-primary clay-focus inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold"
          >
            <EnvelopeSimple size={16} weight="bold" aria-hidden="true" />
            <span>Open draft</span>
          </Link>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-3">
        <section className="clay-card space-y-4 p-6 md:col-span-2">
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Briefcase size={18} weight="duotone" aria-hidden="true" />
            <span>Experience</span>
          </h2>
          <div className="space-y-4">
            {person.experience.map((item) => (
              <div
                key={`${item.org}-${item.period}`}
                className="clay-card-soft space-y-1.5 p-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">
                    {item.title} · {item.org}
                  </p>
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    {item.period}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {item.note}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="clay-card space-y-4 p-6">
          <h2 className="text-lg font-semibold tracking-tight">Background</h2>
          <ul className="space-y-3">
            {person.backgroundNotes.map((note) => (
              <li
                key={note}
                className="clay-inset px-4 py-3 text-sm leading-relaxed text-[var(--text-secondary)]"
              >
                {note}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

export default function PersonProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="space-y-6">
      <Link
        href="/people"
        className="clay-btn-secondary clay-focus inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold"
      >
        <ArrowLeft size={14} weight="bold" aria-hidden="true" />
        <span>Back to People</span>
      </Link>

      <Suspense
        fallback={
          <div className="clay-card p-8 text-sm text-[var(--text-secondary)]">
            Loading profile...
          </div>
        }
      >
        <PersonProfileContent params={params} />
      </Suspense>
    </div>
  );
}
