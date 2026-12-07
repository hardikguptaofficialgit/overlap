import { z } from "zod";
import {
  CITY_DICTIONARY,
  EDUCATION_DICTIONARY,
  SKILL_DICTIONARY,
  canonicalizeCity,
  canonicalizeEducation,
  cleanFactValue,
  extractFromText,
  findEducationInText,
  getSkillPatterns,
} from "@/lib/extract";
import type { ExtractedFact } from "@/lib/types";
import { type LlmEngine, callLlmJson } from "./provider";

export type CvExtractEngine = LlmEngine | "rules";

export interface ExtractCvResult {
  engine: CvExtractEngine;
  name: string | null;
  facts: ExtractedFact[];
}

export interface ExtractCvOptions {
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  apiKey?: string | null;
  metaApiKey?: string | null;
  timeoutMs?: number;
  metaTimeoutMs?: number;
}

const MAX_CV_PROMPT_CHARS = 16_000;

const aiCvResponseSchema = z.object({
  name: z.string().trim().max(120).nullable().optional(),
  college: z
    .array(z.string().trim().min(1).max(120))
    .max(15)
    .optional()
    .default([]),
  companies: z
    .array(z.string().trim().min(1).max(120))
    .max(20)
    .optional()
    .default([]),
  skills: z
    .array(z.string().trim().min(1).max(80))
    .max(40)
    .optional()
    .default([]),
  city: z.string().trim().max(120).nullable().optional(),
  interests: z
    .array(z.string().trim().min(1).max(120))
    .max(20)
    .optional()
    .default([]),
});

const EXTRACT_SYSTEM_PROMPT = [
  "Extract structured candidate facts from the CV text below.",
  'Return ONLY valid JSON with shape: {"name": string | null, "college": string[], "companies": string[], "skills": string[], "city": string | null, "interests": string[]}.',
  "Strict grounding rules:",
  "1. Only include names, colleges, companies, skills, city, and interests explicitly written in the CV text.",
  "2. Never guess, infer, or invent any fact not directly supported by the text.",
  "3. If a field is missing, return null for name/city or [] for arrays.",
].join("\n");

function normalizeWhitespaceLower(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Checks whether `candidate` appears as a case-insensitive substring of `cvText`.
 * Uses word-boundary guards on very short values (<= 3 chars) so "Go" or "MIT"
 * cannot match inside unrelated words like "good" or "submitted".
 */
function isGroundedInCvText(
  cvText: string,
  cvNormalizedLower: string,
  candidate: string
): boolean {
  const cleaned = cleanFactValue(candidate);
  if (cleaned.length < 2) return false;
  const norm = normalizeWhitespaceLower(cleaned);
  if (norm.length < 2) return false;

  if (norm.length <= 3) {
    const boundaryRe = new RegExp(
      `(?<![a-zA-Z0-9])${escapeRegExp(norm)}(?![a-zA-Z0-9])`,
      "i"
    );
    return boundaryRe.test(cvText);
  }

  return (
    cvNormalizedLower.includes(norm) ||
    cvText.toLowerCase().includes(cleaned.toLowerCase())
  );
}

function canonicalCollegeIfKnown(value: string): string {
  const cleaned = cleanFactValue(value);
  for (const edu of EDUCATION_DICTIONARY) {
    if (edu.canonical === "MIT" && /manipal\s+institute/i.test(cleaned)) {
      continue;
    }
    if (edu.patterns.some((re) => re.test(cleaned))) {
      return edu.canonical;
    }
  }
  return cleaned;
}

function canonicalSkillIfKnown(value: string): string {
  const cleaned = cleanFactValue(value);
  for (const skill of SKILL_DICTIONARY) {
    if (
      skill.canonical.toLowerCase() === cleaned.toLowerCase() ||
      skill.patterns.some((re) => re.test(cleaned))
    ) {
      return skill.canonical;
    }
  }
  return cleaned;
}

function canonicalCityIfKnown(value: string): string {
  const cleaned = cleanFactValue(value);
  for (const city of CITY_DICTIONARY) {
    if (city.patterns.some((re) => re.test(cleaned))) {
      return city.canonical === "New Delhi" ? "Delhi" : city.canonical;
    }
  }
  return cleaned;
}

function groundName(
  cvText: string,
  cvNormalizedLower: string,
  rawName: string | null | undefined
): string | null {
  if (!rawName) return null;
  const cleaned = cleanFactValue(rawName.replace(/\s+/g, " "));
  if (cleaned.length < 2 || cleaned.length > 80 || cleaned.includes("@")) {
    return null;
  }
  if (!isGroundedInCvText(cvText, cvNormalizedLower, cleaned)) {
    return null;
  }
  return cleaned;
}

function mergeAndDedupeFacts(
  ruleFacts: ExtractedFact[],
  aiFacts: ExtractedFact[]
): ExtractedFact[] {
  const result: ExtractedFact[] = [];
  const seenKeys = new Set<string>();
  const seenEdu = new Set<string>();
  const seenCity = new Set<string>();

  for (const fact of [...ruleFacts, ...aiFacts]) {
    const value = cleanFactValue(fact.value);
    if (value.length < 2) continue;

    const exactKey = `${fact.kind}::${value.toLowerCase()}`;
    if (seenKeys.has(exactKey)) continue;

    if (fact.kind === "education") {
      const eduKey = canonicalizeEducation(value);
      if (eduKey && seenEdu.has(eduKey)) continue;
      if (eduKey) seenEdu.add(eduKey);
    }

    if (fact.kind === "location") {
      const cityKey = canonicalizeCity(value);
      if (cityKey && seenCity.has(cityKey)) continue;
      if (cityKey) seenCity.add(cityKey);
    }

    seenKeys.add(exactKey);
    result.push({
      kind: fact.kind,
      value,
      source: fact.source,
    });
  }

  return result;
}

/**
 * Extracts structured CV facts using the shared LLM fallback chain (Gemini -> Meta)
 * and grounds every AI value against the CV text or known alias dictionaries
 * before merging with deterministic `extractFromText` results.
 */
export async function extractCvWithAi(
  cvText: string,
  options: ExtractCvOptions = {}
): Promise<ExtractCvResult> {
  if (!cvText || !cvText.trim()) {
    return { engine: "rules", name: null, facts: [] };
  }

  const ruleFacts = extractFromText(cvText);

  const llmRes = await callLlmJson({
    system: EXTRACT_SYSTEM_PROMPT,
    user: `CV_TEXT:\n${cvText.slice(0, MAX_CV_PROMPT_CHARS)}`,
    schema: aiCvResponseSchema,
    signal: options.signal,
    fetchFn: options.fetchFn,
    apiKey: options.apiKey,
    metaApiKey: options.metaApiKey,
    timeoutMs: options.timeoutMs,
    metaTimeoutMs: options.metaTimeoutMs,
  });

  if (!llmRes) {
    return { engine: "rules", name: null, facts: ruleFacts };
  }

  const cvNormalizedLower = normalizeWhitespaceLower(cvText);
  const cvEducationCanonicalKeys = new Set(
    findEducationInText(cvText).map((school) => canonicalizeEducation(school))
  );
  const cvCityCanonicalKeys = new Set(
    CITY_DICTIONARY.filter((city) =>
      city.patterns.some((pattern) => pattern.test(cvText))
    ).map((city) => canonicalizeCity(city.canonical))
  );

  const aiFacts: ExtractedFact[] = [];

  for (const rawCollege of llmRes.data.college) {
    const cleaned = cleanFactValue(rawCollege);
    if (!cleaned) continue;
    const eduKey = canonicalizeEducation(cleaned);
    const groundedByAlias = Boolean(eduKey && cvEducationCanonicalKeys.has(eduKey));
    if (
      isGroundedInCvText(cvText, cvNormalizedLower, cleaned) ||
      groundedByAlias
    ) {
      aiFacts.push({
        kind: "education",
        value: canonicalCollegeIfKnown(cleaned),
        source: "cv",
      });
    }
  }

  for (const rawCompany of llmRes.data.companies) {
    const cleaned = cleanFactValue(rawCompany);
    if (!cleaned) continue;
    if (isGroundedInCvText(cvText, cvNormalizedLower, cleaned)) {
      aiFacts.push({
        kind: "company",
        value: cleaned,
        source: "cv",
      });
    }
  }

  for (const rawSkill of llmRes.data.skills) {
    const cleaned = cleanFactValue(rawSkill);
    if (!cleaned) continue;
    const groundedByAlias = getSkillPatterns(cleaned).some((re) =>
      re.test(cvText)
    );
    if (
      isGroundedInCvText(cvText, cvNormalizedLower, cleaned) ||
      groundedByAlias
    ) {
      aiFacts.push({
        kind: "skill",
        value: canonicalSkillIfKnown(cleaned),
        source: "cv",
      });
    }
  }

  if (llmRes.data.city) {
    const cleanedCity = cleanFactValue(llmRes.data.city);
    if (cleanedCity) {
      const cityKey = canonicalizeCity(cleanedCity);
      const groundedByAlias = Boolean(cityKey && cvCityCanonicalKeys.has(cityKey));
      if (
        isGroundedInCvText(cvText, cvNormalizedLower, cleanedCity) ||
        groundedByAlias
      ) {
        aiFacts.push({
          kind: "location",
          value: canonicalCityIfKnown(cleanedCity),
          source: "cv",
        });
      }
    }
  }

  for (const rawInterest of llmRes.data.interests) {
    const cleaned = cleanFactValue(rawInterest);
    if (!cleaned) continue;
    if (isGroundedInCvText(cvText, cvNormalizedLower, cleaned)) {
      aiFacts.push({
        kind: "interest",
        value: cleaned,
        source: "cv",
      });
    }
  }

  const groundedName = groundName(cvText, cvNormalizedLower, llmRes.data.name);

  return {
    engine: llmRes.engine,
    name: groundedName,
    facts: mergeAndDedupeFacts(ruleFacts, aiFacts),
  };
}
