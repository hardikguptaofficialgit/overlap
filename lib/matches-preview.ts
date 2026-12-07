import { cleanFactValue } from "./extract";
import {
  type MatchUserFactInput,
  type PersonWithCompanyInput,
  rankMatches,
} from "./match";
import type { MatchReason, PreferredStage } from "./types";

export interface MatchPreviewInput {
  facts: MatchUserFactInput[];
  targetSectors?: string[];
  preferredStage?: PreferredStage | "";
  workMode?: string;
}

export interface MatchPreviewItem {
  personId: string;
  personName: string;
  personRole: string;
  companyId: string;
  companyName: string;
  companyCity: string;
  companySector: string;
  companyStage: string;
  score: number;
  chips: MatchReason[];
}

export interface MatchPreviewResult {
  matches: MatchPreviewItem[];
  totalMatches: number;
}

export function matchesPreferredStage(
  companyStage: string,
  preferredStage?: PreferredStage | ""
): boolean {
  if (!preferredStage) return false;
  switch (preferredStage) {
    case "early":
      return /\b(?:early|seed|bootstrapped|series a)\b/i.test(companyStage);
    case "growth":
      return /\b(?:growth|series [bc])\b/i.test(companyStage);
    case "late":
      return /\b(?:late|series [d-z]|public|acquired|merged)\b/i.test(
        companyStage
      );
  }
}

/**
 * Pure preview matcher over in-progress onboarding facts and preferences.
 * Never persists any data; returns top 3 positive-score matches with top 2 overlap chips.
 */
export function buildMatchPreview(
  input: MatchPreviewInput,
  people: PersonWithCompanyInput[],
  limit = 3
): MatchPreviewResult {
  const normalizedFacts: MatchUserFactInput[] = [];
  for (const fact of input.facts ?? []) {
    const cleaned = cleanFactValue(fact.value);
    if (cleaned.length < 2) continue;
    normalizedFacts.push({
      kind: fact.kind ?? fact.label ?? "other",
      value: cleaned,
      source: fact.source ?? "answer",
    });
  }

  const trimmedWorkMode = input.workMode?.trim() ?? "";
  if (
    trimmedWorkMode.length >= 2 &&
    trimmedWorkMode.toLowerCase() !== "remote" &&
    !normalizedFacts.some(
      (f) =>
        f.kind === "location" &&
        f.value.toLowerCase() === trimmedWorkMode.toLowerCase()
    )
  ) {
    normalizedFacts.push({
      kind: "location",
      value: trimmedWorkMode,
      source: "answer",
    });
  }

  const targetSectors = (input.targetSectors ?? [])
    .map((s) => s.trim())
    .filter(Boolean);

  if (normalizedFacts.length === 0 && targetSectors.length === 0) {
    return { matches: [], totalMatches: 0 };
  }

  const ranked = rankMatches(
    { facts: normalizedFacts, targetSectors },
    people
  ).filter((entry) => entry.score > 0 && entry.reasons.length > 0);

  if (input.preferredStage) {
    ranked.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aStage = matchesPreferredStage(a.company.stage, input.preferredStage)
        ? 1
        : 0;
      const bStage = matchesPreferredStage(b.company.stage, input.preferredStage)
        ? 1
        : 0;
      if (bStage !== aStage) return bStage - aStage;
      if (b.reasons.length !== a.reasons.length) {
        return b.reasons.length - a.reasons.length;
      }
      const nameCmp = a.person.name.localeCompare(b.person.name, "en");
      if (nameCmp !== 0) return nameCmp;
      return a.person.id.localeCompare(b.person.id, "en");
    });
  }

  return {
    matches: ranked.slice(0, limit).map((entry) => ({
      personId: entry.person.id,
      personName: entry.person.name,
      personRole: entry.person.role,
      companyId: entry.company.id,
      companyName: entry.company.name,
      companyCity: entry.company.city,
      companySector: entry.company.sector,
      companyStage: entry.company.stage,
      score: entry.score,
      chips: entry.reasons.slice(0, 2),
    })),
    totalMatches: ranked.length,
  };
}
