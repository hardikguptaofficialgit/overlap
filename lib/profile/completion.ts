import type { Profile } from "@/lib/types";

/**
 * Returns true when a stored profile has user background data beyond an empty
 * stub created for pre-onboarding settings (such as saved snippets).
 */
export function isProfileCompleted(profile: Profile | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.name.trim().length > 0 ||
      profile.headline.trim().length > 0 ||
      profile.summary.trim().length > 0 ||
      profile.proofOfWork.trim().length > 0 ||
      profile.skills.length > 0 ||
      profile.targetSectors.length > 0 ||
      profile.targetCities.length > 0 ||
      (profile.cvText ?? "").trim().length > 0
  );
}
