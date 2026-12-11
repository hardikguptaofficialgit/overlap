import { type AiEngine } from "@/lib/ai/provider";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { generateWhyFounderSummary } from "@/lib/ai/why-founder";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { matchPerson } from "@/lib/match";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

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

export async function GET(
  request: Request,
  { params }: { params: Promise<{ personId: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { personId } = await params;
  const validId = routeIdSchema.safeParse(personId);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid founder id.");
  }

  const store = getStore();
  const personRecord = await store.getPerson(validId.data);
  if (!personRecord) {
    return apiError(404, "NOT_FOUND", "Founder not found.");
  }

  const [profile, allFacts, savedMatches] = await Promise.all([
    store.getProfile(user.id),
    store.listFacts(user.id),
    store.listMatches(user.id),
  ]);

  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );

  const savedMatch = savedMatches.find((m) => m.personId === validId.data);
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

  const cacheKey = `${user.id}::${validId.data}`;
  const cached = summaryCache.get(cacheKey);
  if (cached && cached.fingerprint === fingerprint) {
    return Response.json({
      personId: validId.data,
      summary: cached.summary,
      engine: cached.engine,
      cached: true,
    });
  }

  const rateLimited = await checkAiRateLimit(user.id, "AI summary requests");
  if (rateLimited) return rateLimited;

  const result = await generateWhyFounderSummary({
    person: personRecord.person,
    company: personRecord.company,
    reasons,
    signal: request.signal,
  });

  setCachedSummary(cacheKey, {
    summary: result.summary,
    engine: result.engine,
    fingerprint,
    cachedAt: Date.now(),
  });

  return Response.json({
    personId: validId.data,
    summary: result.summary,
    engine: result.engine,
    cached: false,
  });
}
