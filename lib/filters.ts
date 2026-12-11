import type { Company, Person } from "./types";
import type { FilterParams } from "./validation";
import { hasHiringSignal, hasRecentFunding } from "./whynow";

export type FilterChipKey =
  | "q"
  | "stage"
  | "city"
  | "sector"
  | "hiring"
  | "recentFunding";

export interface ActiveFilterChip {
  key: FilterChipKey;
  label: string;
  tone: "sage" | "lilac" | "sky" | "peach" | "butter";
}

const CITY_ALIASES: Record<string, string> = {
  bangalore: "bengaluru",
  bengaluru: "bengaluru",
  bombay: "mumbai",
  mumbai: "mumbai",
  gurgaon: "gurugram",
  gurugram: "gurugram",
  delhi: "delhi",
  "new delhi": "delhi",
  ncr: "delhi",
  "delhi ncr": "delhi",
  "delhi-ncr": "delhi",
  sf: "san francisco",
  "san francisco": "san francisco",
  "bay area": "san francisco",
  "sf bay area": "san francisco",
};

/** Normalizes known city aliases case-insensitively to a shared canonical key. */
export function normalizeCityAlias(city: string): string {
  const cleaned = city.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) return "";
  return CITY_ALIASES[cleaned] ?? cleaned;
}

/** Returns true when two city names match case-insensitively or via known aliases. */
export function cityMatches(candidate: string, filter: string): boolean {
  const normFilter = normalizeCityAlias(filter);
  if (!normFilter) return true;
  return normalizeCityAlias(candidate) === normFilter;
}

/** Resolves a city filter value to the matching dropdown option if one exists. */
export function resolveCityOption(city: string, options: string[]): string {
  const trimmed = city.trim();
  if (!trimmed) return "";
  return options.find((option) => cityMatches(option, trimmed)) ?? trimmed;
}

function equalsIgnoreCase(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function matchesQuery(company: Company, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (cityMatches(company.city, q)) return true;
  return [company.name, company.sector, company.city, company.stage, company.oneLiner]
    .some((field) => field.toLowerCase().includes(q));
}

/** Filters companies against Zod-parsed URL filter params. */
export function filterCompanies(
  companies: Company[],
  filters: Partial<FilterParams>,
  now: Date = new Date()
): Company[] {
  const sector = filters.sector?.trim() ?? "";
  const city = filters.city?.trim() ?? "";
  const stage = filters.stage?.trim() ?? "";
  const query = filters.q?.trim() ?? "";
  const hiringOnly = Boolean(filters.hiring);
  const recentFundingOnly = Boolean(filters.recentFunding);

  return companies.filter((company) => {
    if (sector && !equalsIgnoreCase(company.sector, sector)) {
      return false;
    }
    if (city && !cityMatches(company.city, city)) {
      return false;
    }
    if (stage && !equalsIgnoreCase(company.stage, stage)) {
      return false;
    }
    if (hiringOnly && !hasHiringSignal(company)) {
      return false;
    }
    if (recentFundingOnly && !hasRecentFunding(company, now, 24)) {
      return false;
    }
    if (query && !matchesQuery(company, query)) {
      return false;
    }
    return true;
  });
}

/** Filters enriched match rows against Zod-parsed URL filter params. */
export function filterMatches<
  T extends { company: Company; person: Person },
>(
  items: T[],
  filters: Partial<FilterParams>,
  now: Date = new Date()
): T[] {
  const sector = filters.sector?.trim() ?? "";
  const city = filters.city?.trim() ?? "";
  const stage = filters.stage?.trim() ?? "";
  const hiringOnly = Boolean(filters.hiring);
  const recentFundingOnly = Boolean(filters.recentFunding);

  return items.filter(({ company, person }) => {
    if (sector && !equalsIgnoreCase(company.sector, sector)) {
      return false;
    }
    if (
      city &&
      !cityMatches(company.city, city) &&
      !cityMatches(person.location, city)
    ) {
      return false;
    }
    if (stage && !equalsIgnoreCase(company.stage, stage)) {
      return false;
    }
    if (hiringOnly && !hasHiringSignal(company)) {
      return false;
    }
    if (recentFundingOnly && !hasRecentFunding(company, now, 24)) {
      return false;
    }
    return true;
  });
}

/** Counts active progressive-disclosure filters (excluding free-text search `q`). */
export function countPopoverFilters(filters: Partial<FilterParams>): number {
  let count = 0;
  if (filters.stage?.trim()) count += 1;
  if (filters.city?.trim()) count += 1;
  if (filters.sector?.trim()) count += 1;
  if (filters.hiring) count += 1;
  if (filters.recentFunding) count += 1;
  return count;
}

/** Builds removable pastel chip descriptors for active filters. */
export function getActiveFilterChips(
  filters: Partial<FilterParams>
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  if (filters.q?.trim()) {
    chips.push({
      key: "q",
      label: `Search: ${filters.q.trim()}`,
      tone: "butter",
    });
  }
  if (filters.stage?.trim()) {
    chips.push({
      key: "stage",
      label: `Stage: ${filters.stage.trim()}`,
      tone: "sky",
    });
  }
  if (filters.city?.trim()) {
    chips.push({
      key: "city",
      label: `City: ${filters.city.trim()}`,
      tone: "butter",
    });
  }
  if (filters.sector?.trim()) {
    chips.push({
      key: "sector",
      label: `Domain: ${filters.sector.trim()}`,
      tone: "lilac",
    });
  }
  if (filters.hiring) {
    chips.push({
      key: "hiring",
      label: "Has hiring signal",
      tone: "sage",
    });
  }
  if (filters.recentFunding) {
    chips.push({
      key: "recentFunding",
      label: "Recent funding (24m)",
      tone: "peach",
    });
  }
  return chips;
}

/** Serializes active filters into a clean URL with only non-empty params. */
export function buildFilterUrl(
  pathname: string,
  filters: Partial<FilterParams>
): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.stage?.trim()) params.set("stage", filters.stage.trim());
  if (filters.city?.trim()) params.set("city", filters.city.trim());
  if (filters.sector?.trim()) params.set("sector", filters.sector.trim());
  if (filters.hiring) params.set("hiring", "1");
  if (filters.recentFunding) params.set("recentFunding", "1");
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
