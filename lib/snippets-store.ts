import { getStore, type OverlapStore } from "@/lib/store";
import type { Profile, Snippet } from "@/lib/types";

export async function getUserSnippets(
  userId: string,
  store: OverlapStore = getStore()
): Promise<Snippet[]> {
  const profile = await store.getProfile(userId);
  return Array.isArray(profile?.snippets) ? profile.snippets : [];
}

/**
 * Persists user snippets inside the existing profile JSON (`answers.snippets`)
 * without requiring a database schema change. Creates a minimal unboarded
 * profile container if the user has not completed onboarding yet.
 */
export async function saveUserSnippets(
  userId: string,
  snippets: Snippet[],
  store: OverlapStore = getStore()
): Promise<Snippet[]> {
  const existing = await store.getProfile(userId);
  const now = new Date().toISOString();
  const profile: Profile = existing
    ? {
        ...existing,
        snippets,
        updatedAt: now,
      }
    : {
        id: userId,
        userId,
        name: "",
        email: null,
        headline: "",
        summary: "",
        skills: [],
        targetSectors: [],
        targetCities: [],
        proofOfWork: "",
        cvFileName: null,
        answers: {
          hometown: "",
          collegeCity: "",
          activities: "",
          interests: "",
          targetSectors: [],
        },
        snippets,
        updatedAt: now,
      };

  const saved = await store.saveProfile(userId, profile);
  return saved.snippets ?? [];
}
