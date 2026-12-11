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

function capitalizeFirst(text: string): string {
  if (!text) return text;
  return /^[a-z]/.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

const DANGLING_TRAILING_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "from",
  "in",
  "into",
  "of",
  "on",
  "or",
  "that",
  "the",
  "to",
  "with",
]);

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

  const endPunc = /[.!?]$/.test(normalized) ? normalized.slice(-1) : ".";

  let shortened = normalized
    .replace(
      /^(?:I wanted to reach out and mention that |I wanted to reach out and share that |I wanted to reach out and |I am writing to |I'm writing to |I am reaching out to |I'm reaching out to |I am reaching out because |I'm reaching out because |I wanted to mention that |I wanted to share that |Just wanted to |I would love to |I'd love to |Please note that |As you may know,\s*)/i,
      ""
    )
    .replace(
      /\s*,?\s*(?:if you have a moment|when you get a chance|whenever you have time|if that sounds interesting|if that makes sense)(?=[.!?]?$)/i,
      ""
    )
    .replace(/\s+(?:right now|at the moment|for a bit|very closely|closely)(?=[.!?]?$)/i, "")
    .replace(/\s+/g, " ")
    .trim();

  shortened = capitalizeFirst(shortened);

  // Tighten verbose openings / phrases without altering factual claims
  if (shortened.length >= normalized.length || shortened.length > 55) {
    const tightened = shortened
      .replace(/\bI have been (following|tracking|building|working on|exploring|studying)\b/gi, "$1")
      .replace(/\bI am (?:currently )?(focused on|interested in|working on|building|based in|looking to|excited about|open to)\b/gi, "$1")
      .replace(/\bWe are (building|working on|focused on|hiring)\b/gi, "$1")
      .replace(/\bWould you be open to\b/gi, "Open to")
      .replace(/\bAre you free for\b/gi, "Free for")
      .replace(/\bI work closely with\b/gi, "I work with")
      .replace(/\bI previously worked at\b/gi, "Previously at")
      .replace(/\bin order to\b/gi, "to")
      .replace(/\bas well as\b/gi, "and")
      .replace(/\ba quick (\d+-minute)\b/gi, "a $1")
      .replace(/\b(?:currently|recently|previously|actually|basically|really|very|quite)\s+/gi, "")
      .replace(/\s+/g, " ")
      .trim();

    if (tightened.length >= 2 && tightened.length < shortened.length) {
      shortened = capitalizeFirst(tightened);
    }
  }

  // If still long and contains a trailing comma clause, trim to the primary clause
  if (shortened.length > 90) {
    const commaIdx = shortened.indexOf(",");
    if (commaIdx >= 25 && commaIdx < shortened.length - 15) {
      shortened = `${shortened.slice(0, commaIdx).trim()}${endPunc}`;
    }
  }

  // Fallback tightenings when earlier rules didn't shorten the input
  if (shortened.length >= normalized.length) {
    const droppedLeadPronoun = shortened.replace(
      /^I (?:also )?([a-z]+)/,
      (_m, verb: string) => capitalizeFirst(verb)
    );
    if (droppedLeadPronoun.length < shortened.length && droppedLeadPronoun.length >= 2) {
      shortened = droppedLeadPronoun;
    }
  }

  if (shortened.length >= normalized.length) {
    const commaIdx = shortened.indexOf(",");
    if (commaIdx >= 15 && commaIdx < shortened.length - 8) {
      shortened = `${shortened.slice(0, commaIdx).trim()}${endPunc}`;
    }
  }

  if (shortened.length >= normalized.length) {
    const clauseTrimmed = shortened.replace(
      /\s+(?:that|which|where|because|so)\s+[^.!?]{6,}([.!?]?)$/,
      (_m, punc: string) => punc || endPunc
    );
    if (clauseTrimmed.length >= 12 && clauseTrimmed.length < shortened.length) {
      shortened = clauseTrimmed;
    }
  }

  if (shortened.length >= normalized.length) {
    const prepTrimmed = shortened.replace(
      /\s+(?:for|with|across|around|during)\s+[^.!?]{5,}([.!?]?)$/,
      (_m, punc: string) => punc || endPunc
    );
    if (
      prepTrimmed.length >= 12 &&
      prepTrimmed.split(/\s+/).length >= 3 &&
      prepTrimmed.length < shortened.length
    ) {
      shortened = prepTrimmed;
    }
  }

  if (shortened.length >= normalized.length) {
    const noFillerWord = shortened
      .replace(/\b(?:also|just|closely|directly|actively|hands-on|quick|brief)\s+/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (noFillerWord.length >= 2 && noFillerWord.length < shortened.length) {
      shortened = capitalizeFirst(noFillerWord);
    }
  }

  if (shortened.length >= normalized.length) {
    const strippedPunct = shortened.replace(/[.!?]+$/, "");
    const words = strippedPunct.split(/\s+/).filter(Boolean);
    if (words.length >= 3) {
      // Drop leading pronoun/determiner or trim trailing non-dangling word
      if (/^(?:I|We|You|My|Our|The|A|An)$/i.test(words[0]!)) {
        shortened = `${capitalizeFirst(words.slice(1).join(" "))}${endPunc}`;
      } else {
        const trimmedWords = words.slice(0, -1);
        while (
          trimmedWords.length > 2 &&
          DANGLING_TRAILING_WORDS.has(
            trimmedWords[trimmedWords.length - 1]!.toLowerCase()
          )
        ) {
          trimmedWords.pop();
        }
        const candidate = `${trimmedWords.join(" ")}${endPunc}`;
        if (candidate.length < shortened.length) {
          shortened = candidate;
        }
      }
    }
  }

  if (shortened && !/[.!?]$/.test(shortened) && /[.!?]$/.test(normalized)) {
    shortened = `${shortened}${endPunc}`;
  }

  if (
    shortened.length >= 2 &&
    shortened.length < normalized.length &&
    splitIntoSentences(shortened).length === 1
  ) {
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
