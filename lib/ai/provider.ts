import { z } from "zod";

export const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
export const GEMINI_TIMEOUT_MS = 4_000;

export const META_API_URL = "https://api.meta.ai/v1/chat/completions";
export const META_TIMEOUT_MS = 8_000;
export const DEFAULT_META_MODEL = "muse-ember-1.0";

export type LlmEngine = "gemini" | "meta";
export type AiEngine = LlmEngine | "rules";

export interface AiCallOptions {
  signal?: AbortSignal;
  /** Optional dependency overrides for deterministic unit tests. */
  fetchFn?: typeof fetch;
  apiKey?: string | null;
  metaApiKey?: string | null;
  timeoutMs?: number;
  metaTimeoutMs?: number;
}

const CLICHE_PATTERNS = [
  /hope this email finds you well/i,
  /hope you are doing well/i,
  /touching base/i,
  /pick your brain/i,
  /circle back/i,
  /kindly revert/i,
];

/** Normalizes whitespace and replaces em/en dashes with plain commas. */
export function sanitizeAiPlainText(text: string): string {
  return text
    .replace(/[—–]/g, ", ")
    .replace(/\s+,/g, ",")
    .replace(/\s+/g, " ")
    .trim();
}

/** Checks whether generated copy contains banned outreach cliches. */
export function hasDraftCliche(text: string): boolean {
  return CLICHE_PATTERNS.some((re) => re.test(text));
}

/** Resolves sender display name: profile name, else session user name, else null (never placeholder "Candidate"). */
export function resolveSenderName(
  profileName?: string | null,
  sessionUserName?: string | null
): string | null {
  for (const raw of [profileName, sessionUserName]) {
    const trimmed = raw?.trim();
    if (trimmed && trimmed.toLowerCase() !== "candidate") {
      return trimmed;
    }
  }
  return null;
}

/** Checks whether generated copy contains a placeholder "Candidate" or "[Your Name]" signature. */
export function hasPlaceholderCandidateName(
  text: string,
  resolvedSenderName: string | null
): boolean {
  if (resolvedSenderName?.toLowerCase() === "candidate") {
    return false;
  }
  if (
    /\b(?:best|thanks|thank you|regards|warm regards|best regards|cheers|sincerely|warmly)[\s,]+candidate\b/i.test(
      text
    )
  ) {
    return true;
  }
  if (/(?:^|\n)\s*candidate\s*[.!]?\s*$/i.test(text)) {
    return true;
  }
  if (/\[your\s+name\]/i.test(text)) {
    return true;
  }
  return false;
}

export interface CallLlmJsonInput<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  signal?: AbortSignal;
  /** Optional dependency overrides for deterministic unit tests. */
  fetchFn?: typeof fetch;
  apiKey?: string | null;
  metaApiKey?: string | null;
  timeoutMs?: number;
  metaTimeoutMs?: number;
  temperature?: number;
  /** Optional post-schema domain validation hook; return failure reason to fall back. */
  validateData?: (data: T) => { ok: true } | { ok: false; reason: string };
  /** Optional failure callback for diagnostics and fallback reason tracking. */
  onFailure?: (engine: LlmEngine, reason: string) => void;
}

export interface CallLlmJsonResult<T> {
  engine: LlmEngine;
  data: T;
}

export function stripJsonCodeFences(raw: string): string {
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
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<
  | { ok: true; payload: unknown }
  | { ok: false; reason: string; callerAborted?: boolean }
> {
  if (externalSignal?.aborted) {
    return { ok: false, reason: "aborted", callerAborted: true };
  }

  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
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
      if (externalSignal?.aborted && !timedOut) {
        return { ok: false, reason: "aborted", callerAborted: true };
      }
      if (isTimeoutOrAbortError(err)) {
        return { ok: false, reason: "timeout" };
      }
      return { ok: false, reason: "invalid_json" };
    }
  } catch (err) {
    if (externalSignal?.aborted && !timedOut) {
      return { ok: false, reason: "aborted", callerAborted: true };
    }
    if (isTimeoutOrAbortError(err)) {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "network_error" };
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

function parseAndValidateJson<T>(
  rawText: string,
  schema: z.ZodType<T>,
  validateData?: (data: T) => { ok: true } | { ok: false; reason: string }
): { ok: true; data: T } | { ok: false; reason: string } {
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

  const parsed = schema.safeParse(parsedJson);
  if (!parsed.success) {
    return { ok: false, reason: "schema_failed" };
  }

  if (validateData) {
    const domainCheck = validateData(parsed.data);
    if (!domainCheck.ok) {
      return { ok: false, reason: domainCheck.reason };
    }
  }

  return { ok: true, data: parsed.data };
}

/**
 * Shared JSON LLM caller with Gemini 2.5 Flash -> Meta Muse fallback.
 * Fails fast on 4xx/5xx, timeouts, null content, invalid JSON, or schema mismatches.
 */
export async function callLlmJson<T>({
  system,
  user,
  schema,
  signal,
  fetchFn = fetch,
  apiKey: apiKeyOverride,
  metaApiKey: metaApiKeyOverride,
  timeoutMs = GEMINI_TIMEOUT_MS,
  metaTimeoutMs = META_TIMEOUT_MS,
  temperature = 0.2,
  validateData,
  onFailure,
}: CallLlmJsonInput<T>): Promise<CallLlmJsonResult<T> | null> {
  if (signal?.aborted) {
    return null;
  }

  const geminiApiKey =
    apiKeyOverride !== undefined
      ? apiKeyOverride?.trim()
      : process.env.GEMINI_API_KEY?.trim();

  const metaApiKey =
    metaApiKeyOverride !== undefined
      ? metaApiKeyOverride?.trim()
      : process.env.META_LLAMA_API_KEY?.trim();

  if (!geminiApiKey && !metaApiKey) {
    return null;
  }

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
          ...(system.trim()
            ? { systemInstruction: { parts: [{ text: system }] } }
            : {}),
          contents: [
            {
              role: "user",
              parts: [{ text: user }],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature,
          },
        }),
      },
      timeoutMs,
      signal
    );

    if (!res.ok) {
      onFailure?.("gemini", res.reason);
      if (res.callerAborted) return null;
    } else {
      const jsonText = extractGeminiJsonText(res.payload);
      if (!jsonText) {
        onFailure?.("gemini", "empty_content");
      } else {
        const validated = parseAndValidateJson(jsonText, schema, validateData);
        if (!validated.ok) {
          onFailure?.("gemini", validated.reason);
        } else {
          return { engine: "gemini", data: validated.data };
        }
      }
    }
  }

  if (signal?.aborted) {
    return null;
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
            ...(system.trim() ? [{ role: "system", content: system }] : []),
            { role: "user", content: user },
          ],
          max_tokens: 1500,
          reasoning_effort: "low",
          response_format: { type: "json_object" },
        }),
      },
      metaTimeoutMs,
      signal
    );

    if (!res.ok) {
      onFailure?.("meta", res.reason);
      if (res.callerAborted) return null;
    } else {
      const jsonText = extractMetaJsonText(res.payload);
      if (!jsonText) {
        onFailure?.("meta", "empty_content");
      } else {
        const validated = parseAndValidateJson(jsonText, schema, validateData);
        if (!validated.ok) {
          onFailure?.("meta", validated.reason);
        } else {
          return { engine: "meta", data: validated.data };
        }
      }
    }
  }

  return null;
}
