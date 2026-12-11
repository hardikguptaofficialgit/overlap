import {
  ArrowLeft,
  ArrowUpRight,
  Briefcase,
  Buildings,
  GraduationCap,
  Intersect,
  LinkSimple,
  MapPin,
  Sparkle,
  Tag,
  UserCircle,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DraftEmailButton } from "@/components/ui/draft-email-button";
import { EmailConfidenceBadge } from "@/components/ui/email-confidence-badge";
import { OverlapChip } from "@/components/ui/overlap-chip";
import { UnverifiedNotice } from "@/components/ui/unverified-notice";
import { WhyFounderBox } from "@/components/why-founder-box";
import { requireUser } from "@/lib/auth/session";
import { matchPerson } from "@/lib/match";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  "use cache";
  const { id } = await params;
  const record = await getStore().getPerson(id);
  return {
    title: record ? `${record.person.name} (${record.company.name})` : "Founder",
  };
}

export async function generateStaticParams() {
  const people = await getStore().listPeople();
  return people.map(({ person }) => ({ id: person.id }));
}

async function PersonProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const user = await requireUser(`/people/${id}`);
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    notFound();
  }
  const store = getStore();
  const record = await store.getPerson(validId.data);

  if (!record) {
    notFound();
  }

  const { person, company } = record;
  const [profile, allFacts] = await Promise.all([
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);
  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );
  const hasProfile = Boolean(profile) || profileFacts.length > 0;
  const matchResult = hasProfile
    ? matchPerson(
        {
          facts: profileFacts,
          targetSectors: profile?.targetSectors ?? [],
        },
        record
      )
    : null;

  return (
    <div className="space-y-6">
      {!person.verified ? <UnverifiedNotice /> : null}

      <section className="clay-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="clay-chip-lilac inline-flex h-11 w-11 items-center justify-center">
                <UserCircle size={24} weight="duotone" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {person.name}
                </h1>
                <p className="text-sm text-[var(--text-secondary)]">
                  {person.role} at{" "}
                  <Link
                    href={`/companies/${company.id}`}
                    className="clay-focus inline-flex min-h-10 items-center font-medium text-[var(--text-primary)] hover:underline sm:min-h-0"
                  >
                    {company.name}
                  </Link>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-[var(--text-secondary)]">
                <MapPin size={14} weight="duotone" aria-hidden="true" />
                <span>{person.location}</span>
              </span>
              <span className="clay-chip-lilac inline-flex items-center gap-1.5 px-3 py-1 font-medium">
                <Tag size={13} weight="bold" aria-hidden="true" />
                <span>{company.sector}</span>
              </span>
              <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-[var(--text-secondary)]">
                <Buildings size={14} weight="duotone" aria-hidden="true" />
                <span>{company.stage}</span>
              </span>
              <EmailConfidenceBadge
                personId={person.id}
                confidence={person.emailConfidence}
                email={person.email}
                autoLoad
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DraftEmailButton personId={person.id} />
            <a
              href={company.website}
              target="_blank"
              rel="noopener noreferrer"
              className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
            >
              <span>Company site</span>
              <ArrowUpRight size={14} weight="bold" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      <section className="clay-card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Intersect size={18} weight="bold" aria-hidden="true" />
            <span>Overlap with your background</span>
          </h2>
          {matchResult ? (
            <span className="clay-pill px-3 py-1 font-mono text-xs font-semibold text-[var(--text-secondary)]">
              {matchResult.score} pts
            </span>
          ) : null}
        </div>

        {!hasProfile ? (
          <div className="clay-card-soft flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Add your background to see how you overlap with {person.name}.
            </p>
            <Link
              href="/start"
              className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
            >
              <span>Add background</span>
              <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            <WhyFounderBox personId={person.id} eager />
            {matchResult && matchResult.reasons.length > 0 ? (
              <ul className="space-y-2.5">
                {matchResult.reasons.map((reason, idx) => (
                  <li
                    key={`${reason.kind}-${reason.personFact}-${idx}`}
                    className="clay-card-soft flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <OverlapChip reason={reason} />
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        +{reason.weight} pts
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {reason.source}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="clay-inset px-4 py-3 text-sm text-[var(--text-muted)]">
                No direct overlap found with your current background.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="clay-card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Buildings size={18} weight="duotone" aria-hidden="true" />
            <span>{company.name}</span>
          </h2>
          <Link
            href={`/companies/${company.id}`}
            className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold sm:py-1.5"
          >
            <span>View company</span>
            <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
          </Link>
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-primary)]">
          {company.oneLiner}
        </p>

        <div className="clay-card-soft space-y-1.5 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Why students target {company.name}
          </p>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {company.whyWanted}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span className="clay-pill px-3 py-1">Sector: {company.sector}</span>
          <span className="clay-pill px-3 py-1">Stage: {company.stage}</span>
          <span className="clay-pill px-3 py-1">City: {company.city}</span>
          <span className="clay-pill px-3 py-1">
            Founded {company.foundedYear}
          </span>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="clay-card space-y-4 p-6">
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
            <GraduationCap size={18} weight="duotone" aria-hidden="true" />
            <span>Education</span>
          </h2>
          {person.education.length === 0 ? (
            <p className="clay-inset px-4 py-3 text-sm text-[var(--text-muted)]">
              No education listed in the public sample.
            </p>
          ) : (
            <ul className="space-y-3">
              {person.education.map((entry, idx) => (
                <li
                  key={`${entry.school}-${idx}`}
                  className="clay-card-soft space-y-1 p-4"
                >
                  <p className="font-semibold">{entry.school}</p>
                  {entry.degree || entry.years ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {[entry.degree, entry.years].filter(Boolean).join(" · ")}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="clay-card space-y-4 p-6">
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Briefcase size={18} weight="duotone" aria-hidden="true" />
            <span>Prior Experience</span>
          </h2>
          {person.experience.length === 0 ? (
            <p className="clay-inset px-4 py-3 text-sm text-[var(--text-muted)]">
              No prior roles listed in the public sample.
            </p>
          ) : (
            <ul className="space-y-3">
              {person.experience.map((entry, idx) => (
                <li
                  key={`${entry.company}-${entry.title}-${idx}`}
                  className="clay-card-soft space-y-1 p-4"
                >
                  <p className="font-semibold">{entry.title}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {[entry.company, entry.years].filter(Boolean).join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {person.interests.length > 0 ? (
        <section className="clay-card space-y-4 p-6">
          <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Sparkle size={18} weight="duotone" aria-hidden="true" />
            <span>Public Interests</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            {person.interests.map((interest) => (
              <span
                key={interest}
                className="clay-chip-sage px-3.5 py-1.5 text-xs font-medium"
              >
                {interest}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      <section className="clay-card space-y-3 p-6 text-xs text-[var(--text-secondary)]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">
            Source:
          </span>
          <a
            href={company.source}
            target="_blank"
            rel="noopener noreferrer"
            className="clay-focus inline-flex min-h-10 items-center gap-1 break-all font-mono hover:underline sm:min-h-0"
          >
            <LinkSimple size={13} aria-hidden="true" className="shrink-0" />
            <span>{company.source}</span>
          </a>
        </div>
        {person.publicLinks.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              Public links:
            </span>
            {person.publicLinks.map((url) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="clay-pill clay-focus inline-flex min-h-10 max-w-full items-center gap-1 break-all px-3 py-2 font-mono hover:underline sm:min-h-8 sm:py-1"
              >
                <span>{url}</span>
                <ArrowUpRight size={12} weight="bold" aria-hidden="true" />
              </a>
            ))}
          </div>
        ) : null}
      </section>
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
        href="/matches"
        className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
      >
        <ArrowLeft size={14} weight="bold" aria-hidden="true" />
        <span>Back to Matches</span>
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
