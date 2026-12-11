import { rankMatches } from "./match";
import { isProfileCompleted } from "./profile/completion";
import { getStore, type OverlapStore, type PersonWithCompany } from "./store";
import type { Company, Fact, Match, MatchReason, Person, Profile } from "./types";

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

/** Pure match computation from profile/facts + read-only people dataset. */
export function buildMatchesForUser(input: {
  userId: string;
  profile: Profile | null;
  profileFacts: Fact[];
  people: PersonWithCompany[];
}): Match[] {
  const { userId, profile, profileFacts, people } = input;
  if (!profile && profileFacts.length === 0) {
    return [];
  }

  const ranked = rankMatches(
    {
      facts: profileFacts,
      targetSectors: profile?.targetSectors ?? [],
    },
    people
  );

  const now = new Date().toISOString();
  return ranked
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
}

/**
 * Recomputes user-scoped overlap matches from saved profile + profile facts
 * and persists positive-score matches via the store adapter.
 */
export async function recomputeAndSaveMatchesForUser(
  userId: string,
  store: OverlapStore = getStore(),
  preloaded?: {
    profile: Profile | null;
    profileFacts: Fact[];
  }
): Promise<Match[]> {
  let profile: Profile | null;
  let profileFacts: Fact[];
  let people: PersonWithCompany[];

  if (preloaded) {
    profile = preloaded.profile;
    profileFacts = preloaded.profileFacts;
    people = await store.listPeople();
  } else {
    const [loadedProfile, allFacts, loadedPeople] = await Promise.all([
      store.getProfile(userId),
      store.listFacts(userId),
      store.listPeople(),
    ]);
    profile = loadedProfile;
    profileFacts = allFacts.filter(
      (fact) => fact.personId === null && fact.companyId === null
    );
    people = loadedPeople;
  }

  const matches = buildMatchesForUser({
    userId,
    profile,
    profileFacts,
    people,
  });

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
  profile: Profile | null;
  profileFacts: Fact[];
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
  const hasProfile = isProfileCompleted(profile) || profileFacts.length > 0;

  if (!hasProfile) {
    return {
      hasProfile: false,
      profile,
      profileFacts,
      matches: [],
      computedAt: null,
    };
  }

  let matchRows = existingMatches;
  if (matchRows.length === 0) {
    matchRows = await recomputeAndSaveMatchesForUser(userId, store, {
      profile,
      profileFacts,
    });
  }

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const enriched: EnrichedMatch[] = [];

  for (const match of matchRows) {
    if (match.score <= 0) continue;
    const personRecord = peopleMap.get(match.personId);
    if (!personRecord || personRecord.company.id !== match.companyId) continue;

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
    profile,
    profileFacts,
    matches: enriched,
    computedAt: enriched[0]?.computedAt ?? matchRows[0]?.computedAt ?? null,
  };
}
