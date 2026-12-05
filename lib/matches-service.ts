import { rankMatches } from "./match";
import { getStore, type OverlapStore } from "./store";
import type { Company, Match, MatchReason, Person } from "./types";

export interface EnrichedMatch {
  id: string;
  userId: string;
  personId: string;
  companyId: string;
  score: number;
  reasons: MatchReason[];
  chips: MatchReason[];
  sharedPoints: string[];
  computedAt: string;
  person: Person;
  company: Company;
}

/**
 * Recomputes user-scoped overlap matches from saved profile + profile facts
 * and persists positive-score matches via the store adapter.
 */
export async function recomputeAndSaveMatchesForUser(
  userId: string,
  store: OverlapStore = getStore()
): Promise<Match[]> {
  const [profile, allFacts, people] = await Promise.all([
    store.getProfile(userId),
    store.listFacts(userId),
    store.listPeople(),
  ]);

  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );

  if (!profile && profileFacts.length === 0) {
    return store.saveMatches(userId, []);
  }

  const ranked = rankMatches(
    {
      facts: profileFacts,
      targetSectors: profile?.targetSectors ?? [],
    },
    people
  );

  const now = new Date().toISOString();
  const matches: Match[] = ranked
    .filter((entry) => entry.score > 0 && entry.reasons.length > 0)
    .map((entry) => ({
      id: `${userId}::${entry.person.id}`,
      userId,
      personId: entry.person.id,
      companyId: entry.company.id,
      score: entry.score,
      reasons: entry.reasons,
      sharedPoints: entry.reasons.map((reason) => reason.label),
      computedAt: now,
    }));

  return store.saveMatches(userId, matches);
}

/**
 * Returns user's ranked matches hydrated with person, company, and top-3 chips.
 * If the user has a saved profile/facts but no saved match rows yet, computes once.
 */
export async function listEnrichedMatchesForUser(
  userId: string,
  store: OverlapStore = getStore()
): Promise<{
  hasProfile: boolean;
  matches: EnrichedMatch[];
  computedAt: string | null;
}> {
  const [profile, allFacts, existingMatches, people] = await Promise.all([
    store.getProfile(userId),
    store.listFacts(userId),
    store.listMatches(userId),
    store.listPeople(),
  ]);

  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );
  const hasProfile = Boolean(profile) || profileFacts.length > 0;

  if (!hasProfile) {
    return { hasProfile: false, matches: [], computedAt: null };
  }

  let matchRows = existingMatches;
  if (matchRows.length === 0) {
    matchRows = await recomputeAndSaveMatchesForUser(userId, store);
  }

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const enriched: EnrichedMatch[] = [];

  for (const match of matchRows) {
    if (match.score <= 0) continue;
    const personRecord = peopleMap.get(match.personId);
    if (!personRecord) continue;

    const reasons = Array.isArray(match.reasons) ? match.reasons : [];
    if (reasons.length === 0) continue;

    enriched.push({
      id: match.id,
      userId: match.userId,
      personId: match.personId,
      companyId: match.companyId,
      score: match.score,
      reasons,
      chips: reasons.slice(0, 3),
      sharedPoints: match.sharedPoints ?? reasons.map((r) => r.label),
      computedAt: match.computedAt,
      person: personRecord.person,
      company: personRecord.company,
    });
  }

  enriched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.reasons.length !== a.reasons.length) {
      return b.reasons.length - a.reasons.length;
    }
    const nameCmp = a.person.name.localeCompare(b.person.name, "en");
    if (nameCmp !== 0) return nameCmp;
    return a.person.id.localeCompare(b.person.id, "en");
  });

  return {
    hasProfile: true,
    matches: enriched,
    computedAt: enriched[0]?.computedAt ?? matchRows[0]?.computedAt ?? null,
  };
}
