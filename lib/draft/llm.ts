import { z } from "zod";
import {
  GEMINI_TIMEOUT_MS,
  META_TIMEOUT_MS,
  callLlmJson,
  hasPlaceholderCandidateName,
  resolveSenderName,
  stripJsonCodeFences,
} from "@/lib/ai/provider";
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

const STRICT_LLM_RULES = [
  "You draft concise, honest cold outreach emails from a student/candidate to an Indian startup founder.",
  "Strict rules:",
  "1. Use ONLY the facts listed in ALLOWED_FACTS below. Never invent any company, college, city, skill, year, or metric.",
  "2. If there is no verified overlap between candidate and founder facts, write an honest short note based on sector interest without claiming false overlap.",
  '3. Return ONLY valid JSON matching: {"subject": string, "sentences": [{"text": string, "factIds": string[]}]}.',
  "4. Every factual sentence must list the exact matching ids from ALLOWED_FACTS in factIds[]. Greeting, pure ask, and sign-off sentences must use factIds: [].",
  "5. India-appropriate plain English. No cliches like 'I hope this email finds you well'. No em dashes or en dashes.",
  "6. Sign-off rule: if a sender name (user-name) is in ALLOWED_FACTS, sign off with that name (e.g. 'Best, <name>'). Otherwise end with 'Best,' or 'Best regards' with NO name line. Never write 'Candidate' or '[Your Name]'.",
].join("\n");

const llmDraftResponseSchema = z.object({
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

type LlmDraftPayload = z.infer<typeof llmDraftResponseSchema>;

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
  sessionUserName?: string | null;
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
  metaApiKey?: string | null;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  metaTimeoutMs?: number;
}

export interface GeneratedDraftOutcome {
  subject: string;
  sentences: DraftSentence[];
  body: string;
  engine: DraftEngine;
  llmFallback: boolean;
  fallbackReason?: string;
  allowedFacts: AllowedFact[];
}

function sanitizePlain(text: string): string {
  return text
    .replace(/[—–]/g, ", ")
    .replace(/\s+,/g, ",")
    .replace(/\s+/g, " ")
    .trim();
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
 * Builds the strict prompt sent to AI engines containing ONLY the allowed facts set.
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
    "2. If there is no verified overlap between candidate and founder facts, write an honest short note based on sector interest without claiming false overlap.",
    '3. Return ONLY valid JSON matching: {"subject": string, "sentences": [{"text": string, "factIds": string[]}]}.',
    "4. Every factual sentence must list the exact matching ids from ALLOWED_FACTS in factIds[]. Greeting, pure ask, and sign-off sentences must use factIds: [].",
    "5. India-appropriate plain English. No cliches like 'I hope this email finds you well'. No em dashes or en dashes.",
    "6. Sign-off rule: if a sender name (user-name) is in ALLOWED_FACTS, sign off with that name (e.g. 'Best, <name>'). Otherwise end with 'Best,' or 'Best regards' with NO name line. Never write 'Candidate' or '[Your Name]'.",
    "",
    "ALLOWED_FACTS:",
    JSON.stringify(minimalFacts),
  ].join("\n");
}

type ValidatedDraftResult =
  | {
      ok: true;
      subject: string;
      sentences: DraftSentence[];
      body: string;
    }
  | {
      ok: false;
      reason:
        | "empty_content"
        | "invalid_json"
        | "schema_failed"
        | "invalid_content"
        | "bad_fact_id"
        | "grounding_failed";
    };

function validateParsedDraftPayload(
  payload: LlmDraftPayload,
  allowedFacts: AllowedFact[]
): ValidatedDraftResult {
  const allowedIdSet = new Set(allowedFacts.map((f) => f.id));
  const subject = sanitizePlain(payload.subject);
  if (!subject || CLICHE_PATTERNS.some((re) => re.test(subject))) {
    return { ok: false, reason: "invalid_content" };
  }

  const sentences: DraftSentence[] = [];
  for (const item of payload.sentences) {
    const cleanText = sanitizePlain(item.text);
    if (!cleanText || CLICHE_PATTERNS.some((re) => re.test(cleanText))) {
      return { ok: false, reason: "invalid_content" };
    }
    for (const factId of item.factIds) {
      if (!allowedIdSet.has(factId)) {
        return { ok: false, reason: "bad_fact_id" };
      }
    }
    sentences.push({
      text: cleanText,
      factIds: Array.from(new Set(item.factIds)),
      neutral: item.factIds.length === 0,
    });
  }

  const body = formatSentencesToBody(sentences);
  const resolvedSenderName =
    allowedFacts.find((f) => f.role === "user_name")?.value ?? null;
  if (hasPlaceholderCandidateName(body, resolvedSenderName)) {
    return { ok: false, reason: "invalid_content" };
  }
  const check = factCheckDraft({
    body,
    allowedFacts,
    generatedSentences: sentences,
  });

  if (!check.allBacked) {
    return { ok: false, reason: "grounding_failed" };
  }

  return {
    ok: true,
    subject,
    sentences,
    body,
  };
}

/**
 * Validates raw LLM JSON text through shared markdown-fence stripping,
 * Zod schema parsing, cliche filtering, factId validation, and sentence grounding.
 */
export function validateLlmDraft(
  rawText: string,
  allowedFacts: AllowedFact[]
): ValidatedDraftResult {
  const cleaned = stripJsonCodeFences(rawText);
  if (!cleaned) {
    return { ok: false, reason: "empty_content" };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }

  const validated = llmDraftResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    return { ok: false, reason: "schema_failed" };
  }

  return validateParsedDraftPayload(validated.data, allowedFacts);
}

/**
 * Generates a draft using the fallback chain: Gemini 2.5 Flash -> Meta Muse ->
 * deterministic template, validating AI outputs through the shared Zod schema
 * and sentence fact-checker and switching immediately on any error or timeout.
 */
export async function generateDraftWithOptionalLlm({
  profile,
  sessionUserName,
  facts,
  person,
  company,
  tone,
  seed = 0,
  allowedFacts: providedAllowedFacts,
  isFollowUp = false,
  previousDraft = null,
  apiKey: apiKeyOverride,
  metaApiKey: metaApiKeyOverride,
  fetchFn = fetch,
  timeoutMs = GEMINI_TIMEOUT_MS,
  metaTimeoutMs = META_TIMEOUT_MS,
}: GenerateDraftWithOptionalLlmInput): Promise<GeneratedDraftOutcome> {
  const resolvedSenderName = resolveSenderName(profile?.name, sessionUserName);
  const allowedFacts =
    providedAllowedFacts ??
    buildAllowedFacts({
      profile,
      facts,
      person,
      company,
      sessionUserName: resolvedSenderName,
    });

  const templateFallback = () => {
    const generated = generateTemplateDraft({
      profile,
      sessionUserName: resolvedSenderName,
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

  const prompt = buildStrictLlmPrompt(allowedFacts, tone, seed, {
    isFollowUp,
    previousSubject: previousDraft?.subject,
  });

  const failureReasons: string[] = [];
  let verifiedDraft: Extract<ValidatedDraftResult, { ok: true }> | null = null;

  const llmResult = await callLlmJson({
    system: STRICT_LLM_RULES,
    user: prompt,
    schema: llmDraftResponseSchema,
    apiKey: apiKeyOverride,
    metaApiKey: metaApiKeyOverride,
    fetchFn,
    timeoutMs,
    metaTimeoutMs,
    temperature: 0.7,
    validateData: (data) => {
      const checked = validateParsedDraftPayload(data, allowedFacts);
      if (!checked.ok) {
        return { ok: false, reason: checked.reason };
      }
      verifiedDraft = checked;
      return { ok: true };
    },
    onFailure: (engine, reason) => {
      const entry = `${engine}:${reason}`;
      failureReasons.push(entry);
      console.warn(`[draft/llm] fallback: ${entry}`);
    },
  });

  if (llmResult && verifiedDraft) {
    const draftData: Extract<ValidatedDraftResult, { ok: true }> = verifiedDraft;
    return {
      subject: draftData.subject,
      sentences: draftData.sentences,
      body: draftData.body,
      engine: llmResult.engine,
      llmFallback: false,
      ...(failureReasons.length > 0
        ? { fallbackReason: failureReasons.join(",") }
        : {}),
      allowedFacts,
    };
  }

  const fb = templateFallback();
  if (failureReasons.length === 0) {
    return fb;
  }

  return {
    ...fb,
    llmFallback: true,
    fallbackReason: failureReasons.join(","),
  };
}
