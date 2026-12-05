import {
  ArrowUpRight,
  Buildings,
  Info,
  MapPin,
  Users,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { BrowseFilters } from "@/components/ui/browse-filters";
import { getStore } from "@/lib/store";

type RawSearchParams = Record<string, string | string[] | undefined>;

function readParam(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return value?.trim() ?? "";
}

async function PeopleDirectory({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const resolved = await searchParams;
  const query = readParam(resolved, "q");
  const sector = readParam(resolved, "sector");
  const city = readParam(resolved, "city");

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
          className="clay-focus inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] hover:underline"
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
            className="clay-btn-secondary clay-focus mt-4 inline-flex items-center px-4 py-2 text-xs font-semibold"
          >
            Reset filters
          </Link>
        </section>
      ) : (
        <section className="clay-card overflow-hidden">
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
          href="/background"
          className="clay-btn-secondary clay-focus inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
        >
          <span>Add background</span>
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
          Browse mode only — relevance ranking arrives once a background is
          added.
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
