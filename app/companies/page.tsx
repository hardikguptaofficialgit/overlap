import {
  ArrowUpRight,
  Buildings,
  MapPin,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FiltersPopover } from "@/components/ui/filters-popover";
import { UnverifiedNotice } from "@/components/ui/unverified-notice";
import { requireUser } from "@/lib/auth/session";
import { buildFilterUrl } from "@/lib/filters";
import { getStore } from "@/lib/store";
import { parseFilterParams } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Companies",
  description: "Curated sample of India-based startups with public signals.",
};

type RawSearchParams = Record<string, string | string[] | undefined>;

async function CompaniesDirectory({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requireUser("/companies");
  const resolved = await searchParams;
  const filters = parseFilterParams(resolved);
  const { q: query, sector, city, stage, hiring, recentFunding } = filters;

  const store = getStore();
  const [companies, allCompanies, sectors, cities, stages] = await Promise.all([
    store.listCompanies({
      query,
      sector,
      city,
      stage,
      hiring,
      recentFunding,
    }),
    store.listCompanies(),
    store.listSectors(),
    store.listCities(),
    store.listStages(),
  ]);

  return (
    <div className="space-y-6">
      <FiltersPopover
        key={buildFilterUrl("/companies", filters)}
        pathname="/companies"
        initialFilters={filters}
        stages={stages}
        cities={cities}
        sectors={sectors}
        showSearch
        searchPlaceholder="Search company, sector, city, or description..."
      />

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
        <span>
          Showing {companies.length} of {allCompanies.length}{" "}
          {allCompanies.length === 1 ? "startup" : "startups"}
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
            Clear your active filters or try a broader search.
          </p>
          <Link
            href="/companies"
            className="clay-btn-secondary clay-focus mt-4 inline-flex items-center px-4 py-2 text-xs font-semibold"
          >
            Clear filters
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
