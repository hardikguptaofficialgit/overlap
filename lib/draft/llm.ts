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
const GEMINI_TIMEOUT_MS = 4_000;

const META_API_URL = "https://api.meta.ai/v1/chat/completions";
const META_TIMEOUT_MS = 8_000;
const DEFAULT_META_MODEL = "muse-ember-1.0";

const STRICT_LLM_RULES = [
  "You draft concise, honest cold outreach emails from a student/candidate to an Indian startup founder.",
  "Strict rules:",
  "1. Use ONLY the facts listed in ALLOWED_FACTS below. Never invent any company, college, city, skill, year, or metric.",
  "2. If there is no verified overlap between candidate and founder facts, write an honest short note based on sector interest without claiming false overlap.",
  "3. Return ONLY valid JSON matching: {\"subject\": string, \"sentences\": [{\"text\": string, \"factIds\": string[]}]}.",
  "4. Every factual sentence must list the exact matching ids from ALLOWED_FACTS in factIds[]. Greeting, pure ask, and sign-off sentences must use factIds: [].",
  "5. India-appropriate plain English. No cliches like 'I hope this email finds you well'. No em dashes or en dashes.",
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
    "3. Return ONLY valid JSON matching: {\"subject\": string, \"sentences\": [{\"text\": string, \"factIds\": string[]}]}.",
    "4. Every factual sentence must list the exact matching ids from ALLOWED_FACTS in factIds[]. Greeting, pure ask, and sign-off sentences must use factIds: [].",
    "5. India-appropriate plain English. No cliches like 'I hope this email finds you well'. No em dashes or en dashes.",
    "",
    "ALLOWED_FACTS:",
    JSON.stringify(minimalFacts),
  ].join("\n");
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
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
  return typeof text === "string" && text.trim().length > 0 ? text : null;
}

function extractMetaJsonText(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0] as { message?: unknown; finish_reason?: unknown };
  if (first?.finish_reason === "length") return null;
  const message = first?.message;
  if (typeof message !== "object" || message === null) return null;
  const content = (message as { content?: unknown }).content;
  return typeof content === "string" && content.trim().length > 0 ? content : null;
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

  const allowedIdSet = new Set(allowedFacts.map((f) => f.id));
  const subject = sanitizePlain(validated.data.subject);
  if (!subject || CLICHE_PATTERNS.some((re) => re.test(subject))) {
    return { ok: false, reason: "invalid_content" };
  }

  const sentences: DraftSentence[] = [];
  for (const item of validated.data.sentences) {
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

function isTimeoutOrAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    ((err as { name: unknown }).name === "AbortError" ||
      (err as { name: unknown }).name === "TimeoutError")
  );
}

async function fetchJsonWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: Omit<RequestInit, "signal">,
  timeoutMs: number
): Promise<{ ok: true; payload: unknown } | { ok: false; reason: string }> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      const err = new Error("Request timed out");
      err.name = "TimeoutError";
      controller.abort(err);
      reject(err);
    }, timeoutMs);
  });

  try {
    const response = await Promise.race([
      fetchFn(url, { ...init, signal: controller.signal }),
      timeoutPromise,
    ]);
    if (!response.ok) {
      return { ok: false, reason: `http_${response.status}` };
    }
    try {
      const payload: unknown = await Promise.race([
        response.json(),
        timeoutPromise,
      ]);
      return { ok: true, payload };
    } catch (err) {
      if (isTimeoutOrAbortError(err)) {
        return { ok: false, reason: "timeout" };
      }
      return { ok: false, reason: "invalid_json" };
    }
  } catch (err) {
    if (isTimeoutOrAbortError(err)) {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "network_error" };
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

/**
 * Generates a draft using the fallback chain: Gemini 2.5 Flash -> Meta Muse ->
 * deterministic template, validating AI outputs through the shared Zod schema
 * and sentence fact-checker and switching immediately on any error or timeout.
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
  metaApiKey: metaApiKeyOverride,
  fetchFn = fetch,
  timeoutMs = GEMINI_TIMEOUT_MS,
  metaTimeoutMs = META_TIMEOUT_MS,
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

  const geminiApiKey =
    apiKeyOverride !== undefined
      ? apiKeyOverride?.trim()
      : process.env.GEMINI_API_KEY?.trim();

  const metaApiKey =
    metaApiKeyOverride !== undefined
      ? metaApiKeyOverride?.trim()
      : process.env.META_LLAMA_API_KEY?.trim();

  if (!geminiApiKey && !metaApiKey) {
    return templateFallback();
  }

  const prompt = buildStrictLlmPrompt(allowedFacts, tone, seed, {
    isFollowUp,
    previousSubject: previousDraft?.subject,
  });

  const failureReasons: string[] = [];
  const recordFailure = (reason: string) => {
    failureReasons.push(reason);
    console.warn(`[draft/llm] fallback: ${reason}`);
  };

  if (geminiApiKey) {
    const res = await fetchJsonWithTimeout(
      fetchFn,
      GEMINI_API_URL,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": geminiApiKey,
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
      },
      timeoutMs
    );

    if (!res.ok) {
      recordFailure(`gemini:${res.reason}`);
    } else {
      const jsonText = extractGeminiJsonText(res.payload);
      if (!jsonText) {
        recordFailure("gemini:empty_content");
      } else {
        const validated = validateLlmDraft(jsonText, allowedFacts);
        if (!validated.ok) {
          recordFailure(`gemini:${validated.reason}`);
        } else {
          return {
            subject: validated.subject,
            sentences: validated.sentences,
            body: validated.body,
            engine: "gemini",
            llmFallback: false,
            allowedFacts,
          };
        }
      }
    }
  }

  if (metaApiKey) {
    const metaModel = process.env.META_MODEL?.trim() || DEFAULT_META_MODEL;
    const res = await fetchJsonWithTimeout(
      fetchFn,
      META_API_URL,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${metaApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: metaModel,
          messages: [
            { role: "system", content: STRICT_LLM_RULES },
            { role: "user", content: prompt },
          ],
          max_tokens: 1500,
          reasoning_effort: "low",
          response_format: { type: "json_object" },
        }),
      },
      metaTimeoutMs
    );

    if (!res.ok) {
      recordFailure(`meta:${res.reason}`);
    } else {
      const jsonText = extractMetaJsonText(res.payload);
      if (!jsonText) {
        recordFailure("meta:empty_content");
      } else {
        const validated = validateLlmDraft(jsonText, allowedFacts);
        if (!validated.ok) {
          recordFailure(`meta:${validated.reason}`);
        } else {
          return {
            subject: validated.subject,
            sentences: validated.sentences,
            body: validated.body,
            engine: "meta",
            llmFallback: false,
            ...(failureReasons.length > 0
              ? { fallbackReason: failureReasons.join(",") }
              : {}),
            allowedFacts,
          };
        }
      }
    }
  }

  const fb = templateFallback();
  return {
    ...fb,
    llmFallback: true,
    fallbackReason: failureReasons.join(","),
  };
}
