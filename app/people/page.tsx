import {
  ArrowUpRight,
  Buildings,
  Info,
  MapPin,
  Users,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BrowseFilters } from "@/components/ui/browse-filters";
import { requireUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import { parseBrowseParams } from "@/lib/validation";

export const metadata: Metadata = {
  title: "People",
  description: "Browse founders at Indian startups.",
};

type RawSearchParams = Record<string, string | string[] | undefined>;

async function PeopleDirectory({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requireUser("/people");
  const resolved = await searchParams;
  const { q: query, sector, city } = parseBrowseParams(resolved);

  const store = getStore();
  const [people, sectors, cities] = await Promise.all([
    store.listPeople({ query, sector, city }),
    store.listSectors(),
    store.listCities(),
  ]);

  return (
    <div className="space-y-6">
      <BrowseFilters
        action="/people"
        query={query}
        sector={sector}
        city={city}
        sectors={sectors}
        cities={cities}
        searchPlaceholder="Search name, role, company, or sector..."
      />

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
        <span>
          Showing {people.length} {people.length === 1 ? "founder" : "founders"}
          {sector ? ` in ${sector}` : ""}
          {city ? ` · ${city}` : ""}
        </span>
        <Link
          href="/companies"
          className="clay-focus inline-flex min-h-10 items-center gap-1 font-semibold text-[var(--text-primary)] hover:underline sm:min-h-0"
        >
          <span>Browse companies</span>
          <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
        </Link>
      </div>

      {people.length === 0 ? (
        <section className="clay-card p-8 text-center">
          <p className="text-base font-semibold">No matching founders</p>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Try clearing a filter or searching another name, company, or sector.
          </p>
          <Link
            href="/people"
            className="clay-btn-secondary clay-focus mt-4 inline-flex min-h-11 items-center px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
          >
            Reset filters
          </Link>
        </section>
      ) : (
        <>
          <ul className="space-y-3 md:hidden">
            {people.map(({ person, company }) => (
              <li
                key={person.id}
                className="clay-card flex flex-col gap-3 p-5 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/people/${person.id}`}
                      className="clay-focus inline-flex min-h-10 items-center font-semibold hover:underline"
                    >
                      {person.name}
                    </Link>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {person.role} ·{" "}
                      <Link
                        href={`/companies/${company.id}`}
                        className="clay-focus inline-flex min-h-10 items-center font-medium text-[var(--text-primary)] hover:underline"
                      >
                        {company.name}
                      </Link>
                    </p>
                  </div>
                  <span className="clay-chip-lilac shrink-0 px-2.5 py-0.5 text-xs font-medium">
                    {company.sector}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-clay)] pt-3 text-xs text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={13} aria-hidden="true" />
                    <span>{company.city}</span>
                  </span>
                  <Link
                    href={`/people/${person.id}`}
                    className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-4 py-2 text-xs font-semibold"
                  >
                    <span>View</span>
                    <ArrowUpRight size={14} weight="bold" aria-hidden="true" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>

          <section className="clay-card hidden overflow-hidden md:block">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-clay)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="px-6 py-4">Name</th>
                  <th className="px-6 py-4">Role</th>
                  <th className="px-6 py-4">Company</th>
                  <th className="px-6 py-4">City</th>
                  <th className="px-6 py-4">Sector</th>
                  <th className="px-6 py-4 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-clay)]">
                {people.map(({ person, company }) => (
                  <tr
                    key={person.id}
                    className="transition-colors hover:bg-[var(--bg-surface-soft)]"
                  >
                    <td className="px-6 py-4 font-semibold">
                      <Link
                        href={`/people/${person.id}`}
                        className="clay-focus rounded-md hover:underline"
                      >
                        {person.name}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-[var(--text-secondary)]">
                      {person.role}
                    </td>
                    <td className="px-6 py-4">
                      <Link
                        href={`/companies/${company.id}`}
                        className="clay-focus inline-flex items-center gap-1.5 font-medium hover:underline"
                      >
                        <Buildings
                          size={14}
                          weight="duotone"
                          aria-hidden="true"
                        />
                        <span>{company.name}</span>
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={13} aria-hidden="true" />
                        <span>{company.city}</span>
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="clay-chip-lilac inline-flex px-2.5 py-0.5 text-xs font-medium">
                        {company.sector}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        href={`/people/${person.id}`}
                        className="clay-btn-secondary clay-focus inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold"
                      >
                        <span>View</span>
                        <ArrowUpRight
                          size={14}
                          weight="bold"
                          aria-hidden="true"
                        />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </section>
        </>
      )}
    </div>
  );
}

export default function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
            <Users size={14} weight="bold" aria-hidden="true" />
            <span>Browse</span>
          </span>
          <h1 className="text-3xl font-semibold tracking-tight">People</h1>
          <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
            Browse founders across Indian startups by role, company, sector, and
            city.
          </p>
        </div>

        <Link
          href="/matches"
          className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm font-medium sm:min-h-10"
        >
          <span>View ranked matches</span>
          <ArrowUpRight size={16} weight="bold" aria-hidden="true" />
        </Link>
      </header>

      <div className="clay-inset flex items-start gap-3 px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
        <Info
          size={16}
          weight="duotone"
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-[var(--text-primary)]"
        />
        <p>
          Full directory — open{" "}
          <Link
            href="/matches"
            className="clay-focus inline-flex min-h-10 items-center font-semibold underline sm:min-h-0"
          >
            Matches
          </Link>{" "}
          for founders ranked by your background overlap.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="clay-card p-8 text-sm text-[var(--text-secondary)]">
            Loading founders...
          </div>
        }
      >
        <PeopleDirectory searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
