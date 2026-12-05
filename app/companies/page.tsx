import {
  ArrowUpRight,
  Buildings,
  MapPin,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { BrowseFilters } from "@/components/ui/browse-filters";
import { UnverifiedNotice } from "@/components/ui/unverified-notice";
import { getStore } from "@/lib/store";

type RawSearchParams = Record<string, string | string[] | undefined>;

function readParam(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return value?.trim() ?? "";
}

async function CompaniesDirectory({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const resolved = await searchParams;
  const query = readParam(resolved, "q");
  const sector = readParam(resolved, "sector");
  const city = readParam(resolved, "city");

  const store = getStore();
  const [companies, sectors, cities] = await Promise.all([
    store.listCompanies({ query, sector, city }),
    store.listSectors(),
    store.listCities(),
  ]);

  return (
    <div className="space-y-6">
      <BrowseFilters
        action="/companies"
        query={query}
        sector={sector}
        city={city}
        sectors={sectors}
        cities={cities}
        searchPlaceholder="Search company, sector, city, or description..."
      />

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
        <span>
          Showing {companies.length}{" "}
          {companies.length === 1 ? "startup" : "startups"}
          {sector ? ` in ${sector}` : ""}
          {city ? ` · ${city}` : ""}
        </span>
        <Link
          href="/people"
          className="clay-focus inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] hover:underline"
        >
          <span>Browse founders</span>
          <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
        </Link>
      </div>

      {companies.length === 0 ? (
        <section className="clay-card p-8 text-center">
          <p className="text-base font-semibold">No matching companies</p>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Try clearing a filter or searching another startup or sector.
          </p>
          <Link
            href="/companies"
            className="clay-btn-secondary clay-focus mt-4 inline-flex items-center px-4 py-2 text-xs font-semibold"
          >
            Reset filters
          </Link>
        </section>
      ) : (
        <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {companies.map((company) => (
            <Link
              key={company.id}
              href={`/companies/${company.id}`}
              className="clay-card clay-focus flex flex-col justify-between p-6 transition-transform hover:-translate-y-0.5"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="clay-chip-lilac px-2.5 py-0.5 text-xs font-medium">
                    {company.sector}
                  </span>
                  <span className="clay-pill px-2.5 py-0.5 text-xs text-[var(--text-secondary)]">
                    {company.stage}
                  </span>
                </div>

                <div>
                  <h2 className="text-lg font-semibold tracking-tight">
                    {company.name}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {company.oneLiner}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--border-clay)] pt-3.5 text-xs text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <MapPin size={13} aria-hidden="true" />
                  <span>{company.city}</span>
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                  <span>Founders</span>
                  <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
                </span>
              </div>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}

export default function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
            <Buildings size={14} weight="bold" aria-hidden="true" />
            <span>Browse</span>
          </span>
          <h1 className="text-3xl font-semibold tracking-tight">Companies</h1>
          <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
            Curated sample of India-based startups across fintech, developer
            tools, AI, consumer tech, hiring/edtech, and infrastructure.
          </p>
        </div>

        <Link
          href="/people"
          className="clay-btn-secondary clay-focus inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
        >
          <span>View all founders</span>
          <ArrowUpRight size={16} weight="bold" aria-hidden="true" />
        </Link>
      </header>

      <UnverifiedNotice text="Sample compiled from public knowledge and flagged unverified. Verify details directly on each company's site." />

      <Suspense
        fallback={
          <div className="clay-card p-8 text-sm text-[var(--text-secondary)]">
            Loading companies...
          </div>
        }
      >
        <CompaniesDirectory searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
