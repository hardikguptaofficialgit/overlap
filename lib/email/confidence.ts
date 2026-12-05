import { resolve4, resolveMx } from "node:dns/promises";
import type { Company, EmailConfidence, Person } from "@/lib/types";

export const DNS_TIMEOUT_MS = 3_000;
export const DNS_CACHE_TTL_MS = 10 * 60 * 1000;

export type EmailPatternKey =
  | "first.last"
  | "first"
  | "firstlast"
  | "f.last"
  | "founders@"
  | "hello@";

export type MxStatus = "mx" | "a_only" | "none";
export type ConfidenceLabel = "High" | "Medium" | "Low" | "None";

export interface MxRecordLike {
  exchange: string;
  priority: number;
}

export interface DnsResolver {
  resolveMx(domain: string): Promise<MxRecordLike[]>;
  resolve4(domain: string): Promise<string[]>;
}

export interface DomainDnsResult {
  domain: string;
  mxStatus: MxStatus;
  mxFactor: number;
  mxHosts: string[];
  aRecords: string[];
  timedOut: boolean;
  checkedAt: string;
  cached: boolean;
}

export interface EmailCandidate {
  email: string;
  pattern: EmailPatternKey;
  prior: number;
  score: number;
  label: ConfidenceLabel;
  emailConfidence: EmailConfidence;
  reason: string;
}

export interface EmailConfidenceResult {
  personId: string;
  companyId: string;
  domain: string | null;
  score: number;
  label: ConfidenceLabel;
  mxStatus: MxStatus;
  mxFactor: number;
  mxHosts: string[];
  aRecords: string[];
  timedOut: boolean;
  cached: boolean;
  checkedAt: string;
  reason: string;
  limits: string;
  candidates: EmailCandidate[];
}

interface PatternSpec {
  pattern: EmailPatternKey;
  prior: number;
  description: string;
}

export const EMAIL_PATTERNS: readonly PatternSpec[] = [
  { pattern: "first.last", prior: 85, description: "first.last pattern" },
  { pattern: "first", prior: 75, description: "first-name pattern" },
  { pattern: "firstlast", prior: 65, description: "firstlast pattern" },
  { pattern: "f.last", prior: 60, description: "first-initial.last pattern" },
  { pattern: "founders@", prior: 50, description: "shared founders@ inbox" },
  { pattern: "hello@", prior: 35, description: "general hello@ inbox" },
] as const;

export const HONEST_EMAIL_LIMITS =
  "Catch-all domains and individual mailbox existence cannot be known without SMTP probing. Overlap never probes SMTP or marks guesses as verified.";

const defaultDnsResolver: DnsResolver = {
  resolveMx: (domain) => resolveMx(domain),
  resolve4: (domain) => resolve4(domain),
};

interface CachedDnsEntry {
  result: Omit<DomainDnsResult, "cached">;
  expiresAt: number;
}

const dnsCache = new Map<string, CachedDnsEntry>();

export function clearDnsCache(domain?: string): void {
  if (domain) {
    dnsCache.delete(domain.trim().toLowerCase());
  } else {
    dnsCache.clear();
  }
}

export function extractWebsiteDomain(website: string): string | null {
  const trimmed = website.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || !host.includes(".")) return null;
    return host;
  } catch {
    return null;
  }
}

export function tokenizePersonName(name: string): {
  first: string;
  last: string;
  firstInitial: string;
} {
  const normalized = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .trim();

  const parts = normalized.split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]! : "";
  const firstInitial = first ? first[0]! : "";
  return { first, last, firstInitial };
}

export function scoreToConfidenceLabel(score: number): ConfidenceLabel {
  if (score >= 70) return "High";
  if (score >= 40) return "Medium";
  if (score > 0) return "Low";
  return "None";
}

export function mxFactorForStatus(status: MxStatus): number {
  switch (status) {
    case "mx":
      return 1.0;
    case "a_only":
      return 0.4;
    case "none":
      return 0.0;
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      promise.then((value) => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), ms);
      }),
    ]);
    return result;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function lookupDomainMailRecords(
  domain: string,
  options: {
    resolver?: DnsResolver;
    timeoutMs?: number;
    cacheTtlMs?: number;
    forceRefresh?: boolean;
    now?: number;
  } = {}
): Promise<DomainDnsResult> {
  const normalizedDomain = domain.trim().toLowerCase();
  const now = options.now ?? Date.now();
  const timeoutMs = options.timeoutMs ?? DNS_TIMEOUT_MS;
  const cacheTtlMs = options.cacheTtlMs ?? DNS_CACHE_TTL_MS;
  const resolver = options.resolver ?? defaultDnsResolver;

  if (!options.forceRefresh) {
    const cached = dnsCache.get(normalizedDomain);
    if (cached && cached.expiresAt > now) {
      return { ...cached.result, cached: true };
    }
  }

  let timedOut = false;
  let mxHosts: string[] = [];
  let aRecords: string[] = [];

  try {
    const mxAttempt = await withTimeout(
      resolver.resolveMx(normalizedDomain),
      timeoutMs
    );
    if (mxAttempt.timedOut) {
      timedOut = true;
    } else {
      mxHosts = mxAttempt.value
        .filter((rec) => {
          const exchange = rec.exchange?.trim();
          return Boolean(exchange && exchange !== ".");
        })
        .sort((a, b) => a.priority - b.priority)
        .map((rec) => rec.exchange.trim().replace(/\.$/, "").toLowerCase());
    }
  } catch {
    mxHosts = [];
  }

  if (mxHosts.length === 0) {
    try {
      const aAttempt = await withTimeout(
        resolver.resolve4(normalizedDomain),
        timeoutMs
      );
      if (aAttempt.timedOut) {
        timedOut = true;
      } else {
        aRecords = aAttempt.value.filter(Boolean);
      }
    } catch {
      aRecords = [];
    }
  }

  const mxStatus: MxStatus =
    mxHosts.length > 0 ? "mx" : aRecords.length > 0 ? "a_only" : "none";
  const mxFactor = mxFactorForStatus(mxStatus);
  const resultBase: Omit<DomainDnsResult, "cached"> = {
    domain: normalizedDomain,
    mxStatus,
    mxFactor,
    mxHosts,
    aRecords,
    timedOut,
    checkedAt: new Date(now).toISOString(),
  };

  dnsCache.set(normalizedDomain, {
    result: resultBase,
    expiresAt: now + cacheTtlMs,
  });

  return { ...resultBase, cached: false };
}

function buildPatternEmail(
  pattern: EmailPatternKey,
  domain: string,
  tokens: { first: string; last: string; firstInitial: string }
): string | null {
  switch (pattern) {
    case "first.last":
      return tokens.first && tokens.last
        ? `${tokens.first}.${tokens.last}@${domain}`
        : null;
    case "first":
      return tokens.first ? `${tokens.first}@${domain}` : null;
    case "firstlast":
      return tokens.first && tokens.last
        ? `${tokens.first}${tokens.last}@${domain}`
        : null;
    case "f.last":
      return tokens.firstInitial && tokens.last
        ? `${tokens.firstInitial}.${tokens.last}@${domain}`
        : null;
    case "founders@":
      return `founders@${domain}`;
    case "hello@":
      return `hello@${domain}`;
  }
}

function buildDnsReason(dns: DomainDnsResult): string {
  if (dns.mxStatus === "mx") {
    const primary = dns.mxHosts[0] ?? dns.domain;
    return `MX found (${primary}); pattern estimate only, catch-all unknown without SMTP.`;
  }
  if (dns.mxStatus === "a_only") {
    return `No MX record; A record fallback only. Delivery uncertain and catch-all unknown without SMTP.`;
  }
  if (dns.timedOut) {
    return `DNS lookup timed out for ${dns.domain}; no MX or A record confirmed.`;
  }
  return `No MX or A record found for ${dns.domain}; pattern guesses unlikely to deliver.`;
}

/**
 * Computes ranked pattern email candidates and a 0-100 DNS-backed confidence score.
 * Never claims "verified", never probes SMTP, and never mutates person.email.
 */
export async function computeEmailConfidence({
  person,
  company,
  resolver,
  timeoutMs,
  cacheTtlMs,
  forceRefresh,
  now,
}: {
  person: Person;
  company: Company;
  resolver?: DnsResolver;
  timeoutMs?: number;
  cacheTtlMs?: number;
  forceRefresh?: boolean;
  now?: number;
}): Promise<EmailConfidenceResult> {
  const domain = extractWebsiteDomain(company.website);
  const checkedIso = new Date(now ?? Date.now()).toISOString();

  if (!domain) {
    return {
      personId: person.id,
      companyId: company.id,
      domain: null,
      score: 0,
      label: "None",
      mxStatus: "none",
      mxFactor: 0,
      mxHosts: [],
      aRecords: [],
      timedOut: false,
      cached: false,
      checkedAt: checkedIso,
      reason: "Company website does not provide a valid mail domain.",
      limits: HONEST_EMAIL_LIMITS,
      candidates: [],
    };
  }

  const dns = await lookupDomainMailRecords(domain, {
    resolver,
    timeoutMs,
    cacheTtlMs,
    forceRefresh,
    now,
  });

  const tokens = tokenizePersonName(person.name);
  const dnsReason = buildDnsReason(dns);
  const seenEmails = new Set<string>();
  const candidates: EmailCandidate[] = [];

  for (const spec of EMAIL_PATTERNS) {
    const email = buildPatternEmail(spec.pattern, domain, tokens);
    if (!email || seenEmails.has(email)) continue;
    seenEmails.add(email);

    const score = Math.max(
      0,
      Math.min(100, Math.round(spec.prior * dns.mxFactor))
    );
    const label = scoreToConfidenceLabel(score);

    candidates.push({
      email,
      pattern: spec.pattern,
      prior: spec.prior,
      score,
      label,
      emailConfidence: "pattern",
      reason: `${spec.description} (prior ${spec.prior} × DNS ${dns.mxFactor.toFixed(1)}). ${dnsReason}`,
    });
  }

  candidates.sort((a, b) => b.score - a.score || b.prior - a.prior);

  const top = candidates[0];
  const score = top ? top.score : 0;
  const label = scoreToConfidenceLabel(score);

  return {
    personId: person.id,
    companyId: company.id,
    domain,
    score,
    label,
    mxStatus: dns.mxStatus,
    mxFactor: dns.mxFactor,
    mxHosts: dns.mxHosts,
    aRecords: dns.aRecords,
    timedOut: dns.timedOut,
    cached: dns.cached,
    checkedAt: dns.checkedAt,
    reason: dnsReason,
    limits: HONEST_EMAIL_LIMITS,
    candidates,
  };
}
