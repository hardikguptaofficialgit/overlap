import {
  ArrowRight,
  Buildings,
  DownloadSimple,
  Intersect,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { MatchesListClient } from "@/components/matches-list-client";
import { ProfileEditorPopover } from "@/components/profile-editor-popover";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { FiltersPopover } from "@/components/ui/filters-popover";
import { requireUser } from "@/lib/auth/session";
import {
  buildFilterUrl,
  countPopoverFilters,
  filterMatches,
} from "@/lib/filters";
import { listEnrichedMatchesForUser } from "@/lib/matches-service";
import { getStore } from "@/lib/store";
import { parseFilterParams } from "@/lib/validation";
import { buildWhyNowSignals } from "@/lib/whynow";

export const metadata: Metadata = {
  title: "Matches",
  description: "Founders ranked by grounded overlap with your background.",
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

  const [matchResult, sectors, cities, stages] = await Promise.all([
    listEnrichedMatchesForUser(user.id, store),
    store.listSectors(),
    store.listCities(),
    store.listStages(),
  ]);

  const { profile, profileFacts } = matchResult;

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
            className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-2 px-6 py-3 text-sm font-semibold"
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
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="pt-1 text-xs text-[var(--text-muted)]">
          {activeFilterCount > 0
            ? `Showing ${visibleMatches.length} of ${totalMatches} ${
                totalMatches === 1 ? "founder" : "founders"
              }`
            : `${totalMatches} ${
                totalMatches === 1 ? "founder" : "founders"
              } ranked by overlap`}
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
            Open Profile &amp; facts above to add target sectors, a city, or
            skills, or browse the startup directory.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Link
              href="/companies"
              className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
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
            {totalMatches === 1 ? "founder" : "founders"}.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Link
              href="/matches"
              className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
            >
              Clear filters
            </Link>
            <a
              href={buildFilterUrl("/api/matches/export", filters)}
              download
              className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
            >
              <DownloadSimple size={14} weight="bold" aria-hidden="true" />
              <span>Export CSV</span>
            </a>
          </div>
        </section>
      ) : (
        <MatchesListClient
          items={visibleMatches.map((match) => ({
            person: match.person,
            company: match.company,
            score: match.score,
            chips: match.chips,
            whyNowItems: buildWhyNowSignals(match.company),
          }))}
          exportHref={buildFilterUrl("/api/matches/export", filters)}
        />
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
    <div className="space-y-5">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Matches</h1>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={5} label="Loading matches..." />}
      >
        <MatchesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
