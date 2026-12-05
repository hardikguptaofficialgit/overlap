import { z } from "zod";
import type {
  Company,
  DraftEngine,
  DraftSentence,
  DraftTone,
  Fact,
  Person,
  Profile,
} from "@/lib/types";
import { factCheckDraft } from "./factcheck";
import { type AllowedFact, buildAllowedFacts } from "./facts";
import {
  formatSentencesToBody,
  generateTemplateDraft,
  type PreviousDraftRef,
} from "./template";

const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
const GEMINI_TIMEOUT_MS = 8_000;

const geminiDraftResponseSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  sentences: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(600),
        factIds: z.array(z.string().trim().min(1)).max(20),
      })
    )
    .min(3)
    .max(10),
});

const CLICHE_PATTERNS = [
  /hope this email finds you well/i,
  /hope you are doing well/i,
  /touching base/i,
  /pick your brain/i,
  /circle back/i,
  /kindly revert/i,
];

export interface GenerateDraftWithOptionalLlmInput {
  profile: Profile | null;
  facts: Fact[];
  person: Person;
  company: Company;
  tone: DraftTone;
  seed?: number;
  allowedFacts?: AllowedFact[];
  isFollowUp?: boolean;
  previousDraft?: PreviousDraftRef | null;
  /** Optional dependency overrides for deterministic unit tests. */
  apiKey?: string | null;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface GeneratedDraftOutcome {
  subject: string;
  sentences: DraftSentence[];
  body: string;
  engine: DraftEngine;
  llmFallback: boolean;
  allowedFacts: AllowedFact[];
}

function sanitizePlain(text: string): string {
  return text.replace(/[—–]/g, ", ").replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
}

function toneInstruction(tone: DraftTone): string {
  switch (tone) {
    case "short":
      return "Tone: short (3-4 sentences total, direct ask, crisp and respectful).";
    case "warm":
      return "Tone: warm (5-6 sentences total, friendly curiosity about their work, humble and natural).";
    case "bold":
      return "Tone: bold (4-5 sentences total, confident, specific ask, one clear grounded claim from candidate facts).";
  }
}

/**
 * Builds the strict prompt sent to Gemini containing ONLY the allowed facts set.
 * Never includes raw CV text, emails, or external account metadata.
 */
export function buildStrictLlmPrompt(
  allowedFacts: AllowedFact[],
  tone: DraftTone,
  seed: number,
  options?: { isFollowUp?: boolean; previousSubject?: string }
): string {
  const minimalFacts = allowedFacts.map((f) => ({
    id: f.id,
    text: f.text,
    source: f.source,
  }));

  const modeLine = options?.isFollowUp
    ? `Follow-up nudge mode: write a brief, low-pressure follow-up referencing the previous email${options.previousSubject ? ` ("${options.previousSubject}")` : ""}, citing ONE grounded fact only.`
    : toneInstruction(tone);

  return [
    "You draft concise, honest cold outreach emails from a student/candidate to an Indian startup founder.",
    modeLine,
    `Variation seed: ${seed} (vary phrasing naturally across seeds while keeping every fact accurate).`,
    "Strict rules:",
    "1. Use ONLY the facts listed in ALLOWED_FACTS below. Never invent any company, college, city, skill, year, or metric.",
    "2. If there is no real overlap between candidate and founder facts, write an honest short note based on sector interest without claiming false overlap.",
    "3. Return ONLY valid JSON matching: {\"subject\": string, \"sentences\": [{\"text\": string, \"factIds\": string[]}]}.",
    "4. Every factual sentence must list the exact matching ids from ALLOWED_FACTS in factIds[]. Greeting, pure ask, and sign-off sentences must use factIds: [].",
    "5. India-appropriate plain English. No cliches like 'I hope this email finds you well'. No em dashes or en dashes.",
    "",
    "ALLOWED_FACTS:",
    JSON.stringify(minimalFacts),
  ].join("\n");
}

function extractGeminiJsonText(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const content = (candidates[0] as { content?: unknown })?.content;
  if (typeof content !== "object" || content === null) return null;
  const parts = (content as { parts?: unknown }).parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;
  const text = (parts[0] as { text?: unknown })?.text;
  return typeof text === "string" ? text : null;
}

/**
 * Generates a draft using Gemini REST API when GEMINI_API_KEY is configured,
 * validating the JSON strictly with Zod and falling back silently to the
 * deterministic template on any network, timeout, schema, or grounding failure.
 */
export async function generateDraftWithOptionalLlm({
  profile,
  facts,
  person,
  company,
  tone,
  seed = 0,
  allowedFacts: providedAllowedFacts,
  isFollowUp = false,
  previousDraft = null,
  apiKey: apiKeyOverride,
  fetchFn = fetch,
  timeoutMs = GEMINI_TIMEOUT_MS,
}: GenerateDraftWithOptionalLlmInput): Promise<GeneratedDraftOutcome> {
  const allowedFacts =
    providedAllowedFacts ??
    buildAllowedFacts({ profile, facts, person, company });

  const templateFallback = () => {
    const generated = generateTemplateDraft({
      profile,
      facts,
      person,
      company,
      tone,
      seed,
      allowedFacts,
      isFollowUp,
      previousDraft,
    });
    return {
      ...generated,
      engine: "template" as const,
      llmFallback: false,
      allowedFacts,
    };
  };

  const apiKey =
    apiKeyOverride !== undefined
      ? apiKeyOverride?.trim()
      : process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    return templateFallback();
  }

  try {
    const prompt = buildStrictLlmPrompt(allowedFacts, tone, seed, {
      isFollowUp,
      previousSubject: previousDraft?.subject,
    });
    const response = await fetchFn(GEMINI_API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.7,
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const fb = templateFallback();
      return { ...fb, llmFallback: true };
    }

    const rawResponse: unknown = await response.json();
    const jsonText = extractGeminiJsonText(rawResponse);
    if (!jsonText) {
      const fb = templateFallback();
      return { ...fb, llmFallback: true };
    }

    const parsedJson: unknown = JSON.parse(jsonText);
    const validated = geminiDraftResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      const fb = templateFallback();
      return { ...fb, llmFallback: true };
    }

    const allowedIdSet = new Set(allowedFacts.map((f) => f.id));
    const subject = sanitizePlain(validated.data.subject);
    if (!subject || CLICHE_PATTERNS.some((re) => re.test(subject))) {
      const fb = templateFallback();
      return { ...fb, llmFallback: true };
    }

    const sentences: DraftSentence[] = [];
    for (const item of validated.data.sentences) {
      const cleanText = sanitizePlain(item.text);
      if (!cleanText || CLICHE_PATTERNS.some((re) => re.test(cleanText))) {
        const fb = templateFallback();
        return { ...fb, llmFallback: true };
      }
      for (const factId of item.factIds) {
        if (!allowedIdSet.has(factId)) {
          const fb = templateFallback();
          return { ...fb, llmFallback: true };
        }
      }
      sentences.push({
        text: cleanText,
        factIds: Array.from(new Set(item.factIds)),
        neutral: item.factIds.length === 0,
      });
    }

    const body = formatSentencesToBody(sentences);
    const check = factCheckDraft({
      body,
      allowedFacts,
      generatedSentences: sentences,
    });

    if (!check.allBacked) {
      const fb = templateFallback();
      return { ...fb, llmFallback: true };
    }

    return {
      subject,
      sentences,
      body,
      engine: "gemini",
      llmFallback: false,
      allowedFacts,
    };
  } catch {
    const fb = templateFallback();
    return { ...fb, llmFallback: true };
  }
}
