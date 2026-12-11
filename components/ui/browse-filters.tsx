import { Funnel, MagnifyingGlass, X } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { resolveCityOption } from "@/lib/filters";

interface BrowseFiltersProps {
  action: string;
  query: string;
  sector: string;
  city: string;
  sectors: string[];
  cities: string[];
  searchPlaceholder: string;
}

/** Shared GET-based search and sector/city filter bar for browse pages. */
export function BrowseFilters({
  action,
  query,
  sector,
  city,
  sectors,
  cities,
  searchPlaceholder,
}: BrowseFiltersProps) {
  const hasFilters = Boolean(query || sector || city);

  return (
    <form
      action={action}
      method="get"
      className="clay-card p-4 sm:p-5"
      role="search"
    >
      <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
        <div className="space-y-1.5 sm:col-span-5">
          <label
            htmlFor="browse-query"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
          >
            Search
          </label>
          <div className="relative">
            <MagnifyingGlass
              size={16}
              weight="bold"
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              id="browse-query"
              name="q"
              type="search"
              defaultValue={query}
              placeholder={searchPlaceholder}
              className="clay-inset clay-focus w-full py-2.5 pr-3.5 pl-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        <div className="space-y-1.5 sm:col-span-3">
          <label
            htmlFor="browse-sector"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
          >
            Sector
          </label>
          <select
            id="browse-sector"
            name="sector"
            defaultValue={sector}
            className="clay-inset clay-focus w-full px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
          >
            <option value="">All sectors</option>
            {sectors.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <label
            htmlFor="browse-city"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
          >
            City
          </label>
          <select
            id="browse-city"
            name="city"
            defaultValue={resolveCityOption(city, cities)}
            className="clay-inset clay-focus w-full px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
          >
            <option value="">All cities</option>
            {cities.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 sm:col-span-2 sm:justify-end">
          <button
            type="submit"
            className="clay-btn-primary clay-focus inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold sm:flex-initial"
          >
            <Funnel size={15} weight="bold" aria-hidden="true" />
            <span>Filter</span>
          </button>
          {hasFilters ? (
            <Link
              href={action}
              aria-label="Clear filters"
              title="Clear filters"
              className="clay-btn-secondary clay-focus inline-flex h-10 w-10 shrink-0 items-center justify-center"
            >
              <X size={15} weight="bold" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>
    </form>
  );
}
