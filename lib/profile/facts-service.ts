import { randomUUID } from "node:crypto";
import { cleanFactValue } from "@/lib/extract";
import { recomputeAndSaveMatchesForUser } from "@/lib/matches-service";
import { getStore, type OverlapStore } from "@/lib/store";
import type { Fact, FactKind, FactSource } from "@/lib/types";

export async function listUserProfileFacts(
  userId: string,
  store: OverlapStore = getStore()
): Promise<Fact[]> {
  const all = await store.listFacts(userId);
  return all.filter((fact) => fact.personId === null && fact.companyId === null);
}

export async function syncProfileDerivedFields(
  userId: string,
  profileFacts: Fact[],
  store: OverlapStore = getStore()
): Promise<void> {
  const profile = await store.getProfile(userId);
  if (!profile) {
    await recomputeAndSaveMatchesForUser(userId, store, {
      profile: null,
      profileFacts,
    });
    return;
  }

  const skills = profileFacts
    .filter((fact) => fact.label === "skill")
    .map((fact) => fact.value);
  const targetCities = Array.from(
    new Set(
      [
        profile.answers?.hometown ?? "",
        profile.answers?.collegeCity ?? "",
        ...profileFacts
          .filter((fact) => fact.label === "location")
          .map((fact) => fact.value),
      ]
        .map((c) => c.trim())
        .filter(Boolean)
    )
  );

  const updatedProfile = await store.saveProfile(userId, {
    ...profile,
    skills,
    targetCities,
    updatedAt: new Date().toISOString(),
  });
  await recomputeAndSaveMatchesForUser(userId, store, {
    profile: updatedProfile,
    profileFacts,
  });
}

export async function addUserProfileFact(input: {
  userId: string;
  kind: FactKind;
  value: string;
  source?: FactSource;
  store?: OverlapStore;
}): Promise<{ fact: Fact; facts: Fact[]; created: boolean }> {
  const store = input.store ?? getStore();
  const cleaned = cleanFactValue(input.value);
  const existing = await listUserProfileFacts(input.userId, store);
  const duplicate = existing.find(
    (fact) =>
      fact.label === input.kind &&
      fact.value.toLowerCase() === cleaned.toLowerCase()
  );
  if (duplicate) {
    return { fact: duplicate, facts: existing, created: false };
  }

  const fact: Fact = {
    id: randomUUID(),
    userId: input.userId,
    personId: null,
    companyId: null,
    label: input.kind,
    value: cleaned,
    source: input.source ?? "manual",
    verified: true,
    createdAt: new Date().toISOString(),
  };

  await store.saveFact(input.userId, fact);
  const updatedFacts = await listUserProfileFacts(input.userId, store);
  await syncProfileDerivedFields(input.userId, updatedFacts, store);
  return { fact, facts: updatedFacts, created: true };
}

export async function editUserProfileFact(input: {
  userId: string;
  id: string;
  kind?: FactKind;
  value: string;
  store?: OverlapStore;
}): Promise<{ fact: Fact; facts: Fact[] } | null> {
  const store = input.store ?? getStore();
  const existing = await listUserProfileFacts(input.userId, store);
  const target = existing.find((fact) => fact.id === input.id);
  if (!target) return null;

  const updated: Fact = {
    ...target,
    label: input.kind ?? target.label,
    value: cleanFactValue(input.value),
    verified: true,
  };

  await store.saveFact(input.userId, updated);
  const updatedFacts = await listUserProfileFacts(input.userId, store);
  await syncProfileDerivedFields(input.userId, updatedFacts, store);
  return { fact: updated, facts: updatedFacts };
}

export async function removeUserProfileFact(input: {
  userId: string;
  id: string;
  store?: OverlapStore;
}): Promise<{ deletedId: string; facts: Fact[] } | null> {
  const store = input.store ?? getStore();
  const existing = await listUserProfileFacts(input.userId, store);
  const target = existing.find((fact) => fact.id === input.id);
  if (!target) return null;

  await store.deleteFact(input.userId, input.id);
  const updatedFacts = await listUserProfileFacts(input.userId, store);
  await syncProfileDerivedFields(input.userId, updatedFacts, store);
  return { deletedId: input.id, facts: updatedFacts };
}

/**
 * Applies batched add/remove fact updates in one pass and recomputes matches once.
 */
export async function updateUserProfileFactsBatch(input: {
  userId: string;
  add?: Array<{ kind?: FactKind; value: string }>;
  remove?: string[];
  store?: OverlapStore;
}): Promise<{ added: Fact[]; removedIds: string[]; facts: Fact[] }> {
  const store = input.store ?? getStore();
  let current = await listUserProfileFacts(input.userId, store);
  const removedIds: string[] = [];
  const added: Fact[] = [];

  for (const ref of input.remove ?? []) {
    const trimmed = ref.trim();
    if (!trimmed) continue;
    const match =
      current.find((f) => f.id === trimmed) ??
      current.find((f) => f.value.toLowerCase() === trimmed.toLowerCase());
    if (match) {
      await store.deleteFact(input.userId, match.id);
      removedIds.push(match.id);
      current = current.filter((f) => f.id !== match.id);
    }
  }

  for (const item of input.add ?? []) {
    const kind: FactKind = item.kind ?? "other";
    const value = cleanFactValue(item.value);
    if (value.length < 2) continue;
    const duplicate = current.find(
      (f) => f.label === kind && f.value.toLowerCase() === value.toLowerCase()
    );
    if (duplicate) continue;

    const fact: Fact = {
      id: randomUUID(),
      userId: input.userId,
      personId: null,
      companyId: null,
      label: kind,
      value,
      source: "manual",
      verified: true,
      createdAt: new Date().toISOString(),
    };
    await store.saveFact(input.userId, fact);
    added.push(fact);
    current = [...current, fact];
  }

  const updatedFacts = await listUserProfileFacts(input.userId, store);
  if (added.length > 0 || removedIds.length > 0) {
    await syncProfileDerivedFields(input.userId, updatedFacts, store);
  }
  return { added, removedIds, facts: updatedFacts };
}
