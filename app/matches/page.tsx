import {
  ArrowRight,
  Buildings,
  Intersect,
  MapPin,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ProfileEditorPopover } from "@/components/profile-editor-popover";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { DraftEmailButton } from "@/components/ui/draft-email-button";
import { EmailConfidenceBadge } from "@/components/ui/email-confidence-badge";
import { FiltersPopover } from "@/components/ui/filters-popover";
import { OverlapChip } from "@/components/ui/overlap-chip";
import { WhyNowPill } from "@/components/ui/why-now-pill";
import { requireUser } from "@/lib/auth/session";
import { buildFilterUrl, countPopoverFilters, filterMatches } from "@/lib/filters";
import { listEnrichedMatchesForUser } from "@/lib/matches-service";
import { getStore } from "@/lib/store";
import { parseFilterParams } from "@/lib/validation";
import { buildWhyNowSignals } from "@/lib/whynow";

export const metadata: Metadata = {
  title: "Matches",
  description: "Founders ranked by real overlap with your background.",
};

type RawSearchParams = Record<string, string | string[] | undefined>;

async function MatchesContent({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await connection();
  const user = await requireUser("/matches");
  const resolved = await searchParams;
  const filters = parseFilterParams(resolved);
  const editMode = resolved.edit === "profile";
  const store = getStore();

  const [matchResult, profile, allFacts, sectors, cities, stages] =
    await Promise.all([
      listEnrichedMatchesForUser(user.id, store),
      store.getProfile(user.id),
      store.listFacts(user.id),
      store.listSectors(),
      store.listCities(),
      store.listStages(),
    ]);

  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );

  if (!matchResult.hasProfile) {
    return (
      <section className="clay-card space-y-4 p-8 text-center sm:p-10">
        <span className="clay-chip-sage mx-auto inline-flex h-11 w-11 items-center justify-center">
          <Intersect size={22} weight="bold" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">
            Add your background to see matches
          </h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Drop your CV or answer three quick questions so Overlap can find
            founders who share your school, past companies, stack, or city.
          </p>
        </div>
        <div className="pt-2">
          <Link
            href="/start"
            className="clay-btn-primary clay-focus inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold"
          >
            <span>Add your background</span>
            <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </Link>
        </div>
      </section>
    );
  }

  const totalMatches = matchResult.matches.length;
  const visibleMatches = filterMatches(matchResult.matches, filters);
  const activeFilterCount = countPopoverFilters(filters);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="pt-1 text-xs text-[var(--text-muted)]">
          {activeFilterCount > 0
            ? `Showing ${visibleMatches.length} of ${totalMatches} ${
                totalMatches === 1 ? "founder" : "founders"
              } with grounded overlap`
            : `${totalMatches} ${
                totalMatches === 1 ? "founder" : "founders"
              } with grounded overlap`}
        </p>

        <FiltersPopover
          key={buildFilterUrl("/matches", filters)}
          pathname="/matches"
          initialFilters={filters}
          stages={stages}
          cities={cities}
          sectors={sectors}
          trailingSlot={
            <ProfileEditorPopover
              key={profile?.updatedAt ?? `facts-${profileFacts.length}`}
              profile={profile}
              facts={profileFacts}
              sectors={sectors}
              defaultName={user.name ?? ""}
              defaultEmail={user.email ?? ""}
              initialOpen={editMode}
            />
          }
        />
      </div>

      {totalMatches === 0 ? (
        <section className="clay-card space-y-4 p-8 text-center">
          <h2 className="text-lg font-semibold">No matching founders yet</h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            None of the 88 founders matched your current facts. Open Profile
            &amp; facts above to add target sectors (like Fintech or AI), a
            startup hub city (like Bengaluru or Mumbai), or past companies and
            skills.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Link
              href="/companies"
              className="clay-btn-secondary clay-focus inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold"
            >
              <Buildings size={14} weight="duotone" aria-hidden="true" />
              <span>Browse companies</span>
            </Link>
          </div>
        </section>
      ) : visibleMatches.length === 0 ? (
        <section className="clay-card space-y-4 p-8 text-center">
          <h2 className="text-lg font-semibold">
            No matches fit these filters
          </h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Clear one or more active filters to see all {totalMatches}{" "}
            {totalMatches === 1 ? "founder" : "founders"} matching your
            background.
          </p>
          <div className="pt-1">
            <Link
              href="/matches"
              className="clay-btn-secondary clay-focus inline-flex items-center px-4 py-2 text-xs font-semibold"
            >
              Clear filters
            </Link>
          </div>
        </section>
      ) : (
        <ol className="space-y-4">
          {visibleMatches.map((match, index) => {
            const whyNowItems = buildWhyNowSignals(match.company);
            return (
              <li
                key={match.person.id}
                className="clay-card flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6"
              >
                <div className="min-w-0 flex-1 space-y-3">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="clay-inset inline-flex h-8 min-w-[2.25rem] shrink-0 items-center justify-center px-2 font-mono text-xs font-semibold text-[var(--text-primary)]">
                      #{index + 1}
                    </span>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <Link
                          href={`/people/${match.person.id}`}
                          className="clay-focus rounded-md text-base font-semibold tracking-tight hover:underline"
                        >
                          {match.person.name}
                        </Link>
                        <span className="clay-pill px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                          {match.score} pts
                        </span>
                        <EmailConfidenceBadge
                          personId={match.person.id}
                          confidence={match.person.emailConfidence}
                          email={match.person.email}
                          compact
                          autoLoad={false}
                        />
                      </div>

                      <p className="text-sm text-[var(--text-secondary)]">
                        <span>{match.person.role} @ </span>
                        <Link
                          href={`/companies/${match.company.id}`}
                          className="clay-focus font-medium text-[var(--text-primary)] hover:underline"
                        >
                          {match.company.name}
                        </Link>
                        <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={13} aria-hidden="true" />
                          <span>{match.person.location}</span>
                        </span>
                      </p>
                    </div>
                  </div>

                  {whyNowItems.length > 0 ? (
                    <div>
                      <WhyNowPill
                        items={whyNowItems}
                        companyName={match.company.name}
                      />
                    </div>
                  ) : null}

                  {match.chips.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {match.chips.map((reason, chipIndex) => (
                        <OverlapChip
                          key={`${reason.kind}-${reason.personFact}-${chipIndex}`}
                          reason={reason}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center justify-end sm:pl-4">
                  <DraftEmailButton personId={match.person.id} />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export default function MatchesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <Intersect size={14} weight="bold" aria-hidden="true" />
          <span>Ranked by overlap</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">Matches</h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
          Founders ranked by real overlap with your background. Click any chip
          to inspect its source.
        </p>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={5} label="Loading matches..." />}
      >
        <MatchesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
