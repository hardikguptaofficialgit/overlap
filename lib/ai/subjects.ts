import { z } from "zod";
import { factCheckDraft } from "@/lib/draft/factcheck";
import { type AllowedFact, buildAllowedFacts } from "@/lib/draft/facts";
import { matchPerson } from "@/lib/match";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import {
  type AiCallOptions,
  type AiEngine,
  callLlmJson,
  hasDraftCliche,
  sanitizeAiPlainText,
} from "./provider";

export const MAX_SUBJECT_LENGTH = 60;

export interface SuggestSubjectsInput extends AiCallOptions {
  profile: Profile | null;
  facts: Fact[];
  person: Person;
  company: Company;
  allowedFacts?: AllowedFact[];
  currentSubject?: string;
  body?: string;
}

export interface SuggestSubjectsResult {
  subjects: string[];
  engine: AiEngine;
}

const subjectsResponseSchema = z.object({
  subjects: z.array(z.string().trim().min(3).max(120)).min(1).max(6),
});

const SUBJECTS_SYSTEM_PROMPT = [
  "Generate 3 concise cold-email subject lines (each 60 characters or fewer) for an Indian startup founder.",
  'Return ONLY valid JSON: {"subjects": [string, string, string]}.',
  "Strict grounding rules:",
  "1. Use ONLY facts present in ALLOWED_FACTS. Never invent companies, colleges, cities, skills, years, or metrics.",
  "2. Every subject must be 60 characters or fewer, plain English, no cliches, and no em dashes or en dashes.",
  "3. Make the 3 options distinct in angle (e.g. overlap angle, sector/work angle, direct short ask).",
].join("\n");

function clampSubjectToLimit(raw: string, maxLen = MAX_SUBJECT_LENGTH): string {
  const cleaned = sanitizeAiPlainText(raw).replace(/[.]+$/, "").trim();
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  if (lastSpace >= 20) {
    return sliced.slice(0, lastSpace).trim();
  }
  return sliced.trim();
}

function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim();
}

/**
 * Checks whether a single subject string is <= 60 chars, cliche-free,
 * and passes fact-check against `allowedFacts`.
 */
export function isGroundedSubject(
  rawSubject: string,
  allowedFacts: AllowedFact[]
): string | null {
  const cleaned = sanitizeAiPlainText(rawSubject);
  if (!cleaned || cleaned.length < 4 || cleaned.length > MAX_SUBJECT_LENGTH) {
    return null;
  }
  if (hasDraftCliche(cleaned)) {
    return null;
  }
  const check = factCheckDraft({ body: cleaned, allowedFacts });
  if (!check.allBacked) {
    return null;
  }
  return cleaned;
}

/**
 * Builds 3 deterministic grounded subject lines (<= 60 chars each).
 */
export function buildRulesSubjects({
  profile,
  facts,
  person,
  company,
  allowedFacts: providedAllowedFacts,
}: Pick<
  SuggestSubjectsInput,
  "profile" | "facts" | "person" | "company" | "allowedFacts"
>): string[] {
  const allowedFacts =
    providedAllowedFacts ??
    buildAllowedFacts({ profile, facts, person, company });
  const profileFacts = facts.filter(
    (f) => f.personId === null && f.companyId === null
  );
  const match = matchPerson(
    { facts: profileFacts, targetSectors: profile?.targetSectors ?? [] },
    { person, company }
  );
  const topReason = match.reasons[0];
  const firstName = firstNameOf(person.name);

  const candidates: string[] = [];
  if (topReason) {
    candidates.push(
      `${topReason.userFact} + ${company.name}`,
      `${company.name} note (${topReason.label})`,
      `${topReason.personFact} · note for ${firstName}`
    );
  }
  candidates.push(
    `Quick note for ${firstName} at ${company.name}`,
    `${company.sector} note for ${company.name}`,
    `10-min chat on ${company.name}`,
    `Note for ${company.name} (${company.city})`,
    `Hello from a ${company.sector} builder`
  );

  const results: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const clamped = clampSubjectToLimit(candidate);
    const verified = isGroundedSubject(clamped, allowedFacts);
    if (!verified) continue;
    const key = verified.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(verified);
    if (results.length === 3) break;
  }

  // Guaranteed safe neutral fallbacks if company/person fields produced < 3
  const safeFallbacks = [
    "Quick 10-minute chat?",
    "Short note on your team",
    "Exploring a quick intro",
  ];
  for (const fb of safeFallbacks) {
    if (results.length === 3) break;
    const key = fb.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(fb);
    }
  }

  return results;
}

/**
 * Generates 3 grounded subject lines (<= 60 chars) via Gemini -> Meta -> Rules.
 * Keeps valid grounded subjects from the AI response, drops ungrounded/overlong ones,
 * and tops up any missing slots from deterministic grounded subjects.
 */
export async function suggestSubjectsWithAi(
  input: SuggestSubjectsInput
): Promise<SuggestSubjectsResult> {
  const allowedFacts =
    input.allowedFacts ??
    buildAllowedFacts({
      profile: input.profile,
      facts: input.facts,
      person: input.person,
      company: input.company,
    });

  const minimalFacts = allowedFacts.map((f) => ({
    id: f.id,
    text: f.text,
    source: f.source,
  }));

  const userPrompt = [
    input.currentSubject?.trim()
      ? `CURRENT_SUBJECT: ${sanitizeAiPlainText(input.currentSubject)}`
      : "",
    input.body?.trim()
      ? `DRAFT_EXCERPT: ${sanitizeAiPlainText(input.body).slice(0, 500)}`
      : "",
    "ALLOWED_FACTS:",
    JSON.stringify(minimalFacts),
  ]
    .filter(Boolean)
    .join("\n");

  let keptGrounded: string[] = [];

  const llmRes = await callLlmJson({
    system: SUBJECTS_SYSTEM_PROMPT,
    user: userPrompt,
    schema: subjectsResponseSchema,
    signal: input.signal,
    fetchFn: input.fetchFn,
    apiKey: input.apiKey,
    metaApiKey: input.metaApiKey,
    timeoutMs: input.timeoutMs,
    metaTimeoutMs: input.metaTimeoutMs,
    temperature: 0.4,
    validateData: (data) => {
      const unique: string[] = [];
      const seen = new Set<string>();
      for (const raw of data.subjects) {
        const verified = isGroundedSubject(raw, allowedFacts);
        if (!verified) continue;
        const key = verified.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(verified);
      }
      if (unique.length === 0) {
        return { ok: false, reason: "grounding_failed" };
      }
      keptGrounded = unique.slice(0, 3);
      return { ok: true };
    },
  });

  const rulesSubjects = buildRulesSubjects({
    profile: input.profile,
    facts: input.facts,
    person: input.person,
    company: input.company,
    allowedFacts,
  });

  if (llmRes && keptGrounded.length > 0) {
    const merged = [...keptGrounded];
    const seen = new Set(merged.map((s) => s.toLowerCase()));
    for (const fallback of rulesSubjects) {
      if (merged.length >= 3) break;
      if (!seen.has(fallback.toLowerCase())) {
        seen.add(fallback.toLowerCase());
        merged.push(fallback);
      }
    }
    return {
      subjects: merged.slice(0, 3),
      engine: llmRes.engine,
    };
  }

  return {
    subjects: rulesSubjects,
    engine: "rules",
  };
}
