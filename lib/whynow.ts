import type { Company } from "./types";

export type WhyNowKind = "funding" | "hiring" | "news";

export interface WhyNowItem {
  kind: WhyNowKind;
  text: string;
  source: string;
  freshness: string;
  date?: string;
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Parses a YYYY-MM string into year and 1-based month, or null if invalid. */
export function parseYearMonth(
  raw: string
): { year: number; month: number } | null {
  const match = YEAR_MONTH_RE.exec(raw.trim());
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
  };
}

/** Formats a YYYY-MM date string as readable text (e.g. "May 2025"). */
export function formatSignalDate(raw: string): string {
  const parsed = parseYearMonth(raw);
  if (!parsed) return raw;
  const monthLabel = MONTH_NAMES[parsed.month - 1];
  return monthLabel ? `${monthLabel} ${parsed.year}` : String(parsed.year);
}

/** Computes whole months elapsed between YYYY-MM and `now`. */
export function monthsSinceYearMonth(
  raw: string,
  now: Date = new Date()
): number | null {
  const parsed = parseYearMonth(raw);
  if (!parsed) return null;
  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  return (nowYear - parsed.year) * 12 + (nowMonth - parsed.month);
}

/** Computes a plain-language freshness label for a YYYY-MM signal. */
export function computeFreshnessLabel(
  raw: string,
  now: Date = new Date()
): string {
  const diff = monthsSinceYearMonth(raw, now);
  if (diff === null) return "Public signal";
  if (diff <= 6) return "Recent";
  if (diff <= 24) return "Past 2 yrs";
  const parsed = parseYearMonth(raw);
  return parsed ? String(parsed.year) : "Earlier";
}

function formatRoleList(roles: string[]): string {
  const clean = roles.map((r) => r.trim()).filter(Boolean).slice(0, 3);
  if (clean.length === 0) return "";
  if (clean.length === 1) return clean[0]!;
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean[0]}, ${clean[1]}, and ${clean[2]}`;
}

/** Returns true when a company has a public hiring/careers signal. */
export function hasHiringSignal(company: Pick<Company, "signals">): boolean {
  const roles = company.signals?.hiring?.roles;
  return Array.isArray(roles) && roles.length > 0;
}

/** Returns true when a company has a funding signal within `windowMonths` (default 24). */
export function hasRecentFunding(
  company: Pick<Company, "signals">,
  now: Date = new Date(),
  windowMonths = 24
): boolean {
  const date = company.signals?.funding?.date;
  if (!date) return false;
  const diff = monthsSinceYearMonth(date, now);
  if (diff === null) return false;
  return diff >= 0 && diff <= windowMonths;
}

/**
 * Produces up to 3 plain-language "Why now" lines from a company's signals.
 * Returns an empty array when the company has no signals (never invents filler).
 */
export function buildWhyNowSignals(
  company: Pick<Company, "signals">,
  now: Date = new Date()
): WhyNowItem[] {
  const signals = company.signals;
  if (!signals) return [];

  const items: WhyNowItem[] = [];

  if (signals.funding) {
    const { round, amount, date, source } = signals.funding;
    const dateLabel = formatSignalDate(date);
    const amountPart = amount ? ` (${amount})` : "";
    items.push({
      kind: "funding",
      text: `Raised ${round}${amountPart} in ${dateLabel}`,
      source,
      freshness: computeFreshnessLabel(date, now),
      date,
    });
  }

  if (signals.news) {
    const { title, date, source } = signals.news;
    const dateLabel = formatSignalDate(date);
    items.push({
      kind: "news",
      text: `${title} (${dateLabel})`,
      source,
      freshness: computeFreshnessLabel(date, now),
      date,
    });
  }

  if (signals.hiring && signals.hiring.roles.length > 0) {
    const roleText = formatRoleList(signals.hiring.roles);
    items.push({
      kind: "hiring",
      text: `Careers page lists ${roleText} roles`,
      source: signals.hiring.source,
      freshness: "Careers page",
    });
  }

  return items.slice(0, 3);
}
