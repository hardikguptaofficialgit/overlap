import type { AiEngine } from "@/lib/ai/provider";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { generateWhyFounderSummary } from "@/lib/ai/why-founder";
import { matchPerson } from "@/lib/match";
import { getStore, type OverlapStore } from "@/lib/store";

interface CachedSummaryEntry {
  summary: string;
  engine: AiEngine;
  fingerprint: string;
  cachedAt: number;
}

const MAX_CACHE_ENTRIES = 2000;
const summaryCache = new Map<string, CachedSummaryEntry>();

function setCachedSummary(key: string, entry: CachedSummaryEntry) {
  if (summaryCache.size >= MAX_CACHE_ENTRIES && !summaryCache.has(key)) {
    const oldestKey = summaryCache.keys().next().value;
    if (oldestKey !== undefined) {
      summaryCache.delete(oldestKey);
    }
  }
  summaryCache.set(key, entry);
}

export type WhyFounderServiceResult =
  | {
      ok: true;
      personId: string;
      summary: string;
      engine: AiEngine;
      cached: boolean;
    }
  | { ok: false; code: "NOT_FOUND"; message: string }
  | { ok: false; code: "RATE_LIMITED"; message: string; rateLimitResponse: Response };

export async function getWhyFounderSummaryForUser(input: {
  userId: string;
  personId: string;
  store?: OverlapStore;
  signal?: AbortSignal;
}): Promise<WhyFounderServiceResult> {
  const store = input.store ?? getStore();
  const personRecord = await store.getPerson(input.personId);
  if (!personRecord) {
    return { ok: false, code: "NOT_FOUND", message: "Founder not found." };
  }

  const [profile, allFacts, savedMatches] = await Promise.all([
    store.getProfile(input.userId),
    store.listFacts(input.userId),
    store.listMatches(input.userId),
  ]);

  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );

  const savedMatch = savedMatches.find((m) => m.personId === input.personId);
  const reasons =
    savedMatch?.reasons && savedMatch.reasons.length > 0
      ? savedMatch.reasons
      : matchPerson(
          {
            facts: profileFacts,
            targetSectors: profile?.targetSectors ?? [],
          },
          personRecord
        ).reasons;

  const fingerprint = JSON.stringify({
    reasons: reasons.map((r) => [r.kind, r.userFact, r.personFact]),
    person: [personRecord.person.name, personRecord.person.role],
    company: [personRecord.company.name, personRecord.company.oneLiner],
  });

  const cacheKey = `${input.userId}::${input.personId}`;
  const cached = summaryCache.get(cacheKey);
  if (cached && cached.fingerprint === fingerprint) {
    return {
      ok: true,
      personId: input.personId,
      summary: cached.summary,
      engine: cached.engine,
      cached: true,
    };
  }

  const rateLimited = await checkAiRateLimit(
    input.userId,
    "AI summary requests"
  );
  if (rateLimited) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      message: "AI rate limit exceeded. Please try again later.",
      rateLimitResponse: rateLimited,
    };
  }

  const result = await generateWhyFounderSummary({
    person: personRecord.person,
    company: personRecord.company,
    reasons,
    signal: input.signal,
  });

  setCachedSummary(cacheKey, {
    summary: result.summary,
    engine: result.engine,
    fingerprint,
    cachedAt: Date.now(),
  });

  return {
    ok: true,
    personId: input.personId,
    summary: result.summary,
    engine: result.engine,
    cached: false,
  };
}
