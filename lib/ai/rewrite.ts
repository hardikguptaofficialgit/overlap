import { z } from "zod";
import {
  type FactCheckResult,
  factCheckDraft,
  splitIntoSentences,
} from "@/lib/draft/factcheck";
import type { AllowedFact } from "@/lib/draft/facts";
import {
  type AiCallOptions,
  type AiEngine,
  callLlmJson,
  hasDraftCliche,
  sanitizeAiPlainText,
} from "./provider";

export type RewriteMode = "shorter" | "warmer" | "more specific";

export interface RewriteSentenceInput extends AiCallOptions {
  sentence: string;
  mode: RewriteMode;
  allowedFacts: AllowedFact[];
}

export interface RewriteSentenceResult {
  original: string;
  rewritten: string;
  mode: RewriteMode;
  engine: AiEngine;
  factCheck: FactCheckResult;
  fallbackUsed: boolean;
  note?: string;
}

const rewriteResponseSchema = z.object({
  rewritten: z.string().trim().min(2).max(600),
});

const REWRITE_SYSTEM_PROMPT = [
  "Rewrite a single sentence from a cold outreach email in the requested style mode.",
  'Return ONLY valid JSON: {"rewritten": string}.',
  "Strict grounding rules:",
  "1. Output MUST be exactly one sentence.",
  "2. Use ONLY facts already in the original sentence or in ALLOWED_FACTS. Never invent any company, college, city, skill, year, or metric.",
  "3. Keep plain India-appropriate English. No cliches, no em dashes or en dashes.",
].join("\n");

function modeInstruction(mode: RewriteMode): string {
  switch (mode) {
    case "shorter":
      return "Make the sentence noticeably tighter and shorter without dropping its main point.";
    case "warmer":
      return "Make the sentence warmer, natural, and conversational without sounding sycophantic.";
    case "more specific":
      return "Make the sentence more concrete using ONLY facts explicitly listed in ALLOWED_FACTS.";
  }
}

/**
 * Rules fallback for sentence rewriting:
 * - "shorter": trims filler lead-ins/whitespace and shortens gracefully.
 * - "warmer" | "more specific": preserves the original sentence to avoid guessing claims.
 */
export function rulesRewriteSentence(
  sentence: string,
  mode: RewriteMode
): string {
  const normalized = sanitizeAiPlainText(sentence);
  if (mode !== "shorter") {
    return normalized;
  }

  let shortened = normalized
    .replace(
      /^(?:I wanted to reach out and |I am writing to |Just wanted to |I would love to )/i,
      ""
    )
    .replace(/\s+(?:if you have a moment|when you get a chance)(?=[.!?]?$)/i, "")
    .trim();

  if (shortened && /^[a-z]/.test(shortened)) {
    shortened = shortened.charAt(0).toUpperCase() + shortened.slice(1);
  }

  // If still long and contains a trailing comma clause, trim to the primary clause
  if (shortened.length > 90) {
    const commaIdx = shortened.indexOf(",");
    if (commaIdx >= 25 && commaIdx < shortened.length - 15) {
      const endPunc = /[.!?]$/.test(shortened) ? shortened.slice(-1) : ".";
      shortened = `${shortened.slice(0, commaIdx).trim()}${endPunc}`;
    }
  }

  if (shortened.length < normalized.length) {
    return shortened;
  }

  return normalized;
}

function hasNoNewUnsupportedClaims(
  originalCheck: FactCheckResult,
  candidateCheck: FactCheckResult
): boolean {
  if (candidateCheck.unsupportedCount === 0) {
    return true;
  }
  if (originalCheck.unsupportedCount === 0) {
    return false;
  }
  if (candidateCheck.unsupportedCount > originalCheck.unsupportedCount) {
    return false;
  }

  const originalOffending = new Set(
    originalCheck.sentences
      .flatMap((s) => s.offendingPhrases)
      .map((p) => p.toLowerCase())
  );

  for (const sentence of candidateCheck.sentences) {
    for (const phrase of sentence.offendingPhrases) {
      if (!originalOffending.has(phrase.toLowerCase())) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Rewrites a single draft sentence via Gemini -> Meta -> Rules fallback,
 * verifying the rewritten sentence introduces zero new unsupported claims.
 */
export async function rewriteSentenceWithAi(
  input: RewriteSentenceInput
): Promise<RewriteSentenceResult> {
  const original = sanitizeAiPlainText(input.sentence);
  const originalCheck = factCheckDraft({
    body: original,
    allowedFacts: input.allowedFacts,
  });

  const minimalFacts = input.allowedFacts.map((f) => ({
    id: f.id,
    text: f.text,
    source: f.source,
  }));

  const userPrompt = [
    `MODE: ${input.mode}`,
    `INSTRUCTION: ${modeInstruction(input.mode)}`,
    `ORIGINAL_SENTENCE: ${original}`,
    "ALLOWED_FACTS:",
    JSON.stringify(minimalFacts),
  ].join("\n");

  const failureReasons: string[] = [];
  let verifiedResult: { rewritten: string; factCheck: FactCheckResult } | null =
    null;

  const llmRes = await callLlmJson({
    system: REWRITE_SYSTEM_PROMPT,
    user: userPrompt,
    schema: rewriteResponseSchema,
    signal: input.signal,
    fetchFn: input.fetchFn,
    apiKey: input.apiKey,
    metaApiKey: input.metaApiKey,
    timeoutMs: input.timeoutMs,
    metaTimeoutMs: input.metaTimeoutMs,
    temperature: 0.3,
    validateData: (data) => {
      const candidate = sanitizeAiPlainText(data.rewritten);
      if (!candidate || hasDraftCliche(candidate)) {
        return { ok: false, reason: "invalid_content" };
      }
      if (splitIntoSentences(candidate).length !== 1) {
        return { ok: false, reason: "must_be_single_sentence" };
      }
      const check = factCheckDraft({
        body: candidate,
        allowedFacts: input.allowedFacts,
      });
      if (!hasNoNewUnsupportedClaims(originalCheck, check)) {
        return { ok: false, reason: "grounding_failed" };
      }
      verifiedResult = { rewritten: candidate, factCheck: check };
      return { ok: true };
    },
    onFailure: (engine, reason) => {
      failureReasons.push(`${engine}:${reason}`);
    },
  });

  if (llmRes && verifiedResult) {
    const resolved: { rewritten: string; factCheck: FactCheckResult } =
      verifiedResult;
    return {
      original,
      rewritten: resolved.rewritten,
      mode: input.mode,
      engine: llmRes.engine,
      factCheck: resolved.factCheck,
      fallbackUsed: false,
    };
  }

  const fallbackText = rulesRewriteSentence(original, input.mode);
  const fallbackCheck = factCheckDraft({
    body: fallbackText,
    allowedFacts: input.allowedFacts,
  });

  const failedGrounding = failureReasons.some((r) =>
    r.includes("grounding_failed")
  );
  const note = failedGrounding
    ? input.mode === "shorter"
      ? "AI rewrite added unverified claims, so a safely trimmed sentence was used."
      : "AI rewrite added unverified claims, so the original sentence was kept."
    : input.mode === "shorter"
      ? "AI unavailable; trimmed sentence using safe rules."
      : "AI unavailable; kept original sentence to protect accuracy.";

  return {
    original,
    rewritten: fallbackText,
    mode: input.mode,
    engine: "rules",
    factCheck: fallbackCheck,
    fallbackUsed: true,
    note,
  };
}
