import { z } from "zod";
import { type FactCheckResult, factCheckDraft } from "@/lib/draft/factcheck";
import { type AllowedFact, buildAllowedFacts } from "@/lib/draft/facts";
import { formatSentencesToBody } from "@/lib/draft/template";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import {
  type AiCallOptions,
  type AiEngine,
  callLlmJson,
  hasDraftCliche,
  hasPlaceholderCandidateName,
  resolveSenderName,
  sanitizeAiPlainText,
} from "./provider";

export interface SuggestReplyInput extends AiCallOptions {
  replyText: string;
  originalSubject: string;
  originalBody?: string;
  profile: Profile | null;
  sessionUserName?: string | null;
  facts: Fact[];
  person: Person;
  company: Company;
  allowedFacts?: AllowedFact[];
}

export interface SuggestReplyResult {
  subject: string;
  body: string;
  engine: AiEngine;
  factCheck: FactCheckResult;
  allowedFacts: AllowedFact[];
}

const replySuggestResponseSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  sentences: z
    .array(
      z.object({
        text: z.string().trim().min(2).max(500),
      })
    )
    .min(2)
    .max(6),
});

const REPLY_SUGGEST_SYSTEM_PROMPT = [
  "Draft a concise, helpful response to a startup founder who replied to a candidate's cold email.",
  'Return ONLY valid JSON: {"subject": string, "sentences": [{"text": string}]}.',
  "Strict grounding rules:",
  "1. Ground every factual detail ONLY in ALLOWED_FACTS and FOUNDER_REPLY_TEXT.",
  "2. Never invent dates, times, links, companies, colleges, skills, metrics, or commitments not present in the inputs.",
  "3. Keep it short (3-5 sentences including greeting and sign-off), polite, and direct. No cliches, no em dashes or en dashes.",
  "4. Greet the founder by their first name (FOUNDER_FIRST_NAME, e.g. 'Hi Harshil,'). Never use a bare 'Hello,' or 'Hi,' without their name.",
  "5. Sign off with SENDER_NAME if provided; if SENDER_NAME is none, end with 'Best regards' with NO name line. Never write 'Candidate' or '[Your Name]'.",
].join("\n");

function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "there";
}

function cleanBaseSubject(raw: string, fallbackCompany: string): string {
  const cleaned = sanitizeAiPlainText(raw).replace(/^re:\s*/i, "").trim();
  return cleaned || fallbackCompany;
}

/**
 * Builds the closed allowed-facts list including the founder's reply text
 * as an explicit `"Founder reply"` source.
 */
export function buildReplyAllowedFacts({
  profile,
  sessionUserName,
  facts,
  person,
  company,
  replyText,
  baseAllowedFacts,
}: Pick<
  SuggestReplyInput,
  "profile" | "sessionUserName" | "facts" | "person" | "company" | "replyText"
> & { baseAllowedFacts?: AllowedFact[] }): AllowedFact[] {
  const base =
    baseAllowedFacts ??
    buildAllowedFacts({ profile, facts, person, company, sessionUserName });
  const trimmedReply = sanitizeAiPlainText(replyText);
  if (!trimmedReply) return base;

  return [
    ...base,
    {
      id: "founder-reply",
      text: `Founder reply: ${trimmedReply}`,
      source: "Founder reply",
      role: "founder_reply",
      value: trimmedReply,
    },
  ];
}

/**
 * Deterministic grounded fallback reply grounded strictly on user/company facts
 * and the founder's reply text.
 */
export function buildRulesReplySuggestion({
  replyText,
  originalSubject,
  profile,
  sessionUserName,
  facts,
  person,
  company,
  allowedFacts: providedAllowedFacts,
}: Pick<
  SuggestReplyInput,
  | "replyText"
  | "originalSubject"
  | "profile"
  | "sessionUserName"
  | "facts"
  | "person"
  | "company"
  | "allowedFacts"
>): Omit<SuggestReplyResult, "engine"> {
  const allowedFacts = buildReplyAllowedFacts({
    profile,
    sessionUserName,
    facts,
    person,
    company,
    replyText,
    baseAllowedFacts: providedAllowedFacts,
  });

  const firstName = firstNameOf(person.name);
  const baseSubject = cleanBaseSubject(originalSubject, company.name);
  const subject = sanitizeAiPlainText(`Re: ${baseSubject}`).slice(0, 140);
  const userName = resolveSenderName(profile?.name, sessionUserName);
  const signOff = userName ? `Best, ${userName}` : "Best regards";

  const asksForTimeOrCall =
    /\b(?:call|chat|meet|slot|time|calendar|schedule|week|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(
      replyText
    );
  const asksForWorkOrLink =
    /\b(?:resume|cv|portfolio|github|project|work|repo|link|links|sample)\b/i.test(
      replyText
    );
  const asksQuestion =
    /\?|\b(?:what|how|why|when|where|which|who|could you|can you|would you|do you|are you|did you|tell me)\b/i.test(
      replyText
    );

  const middleLines: string[] = [
    `Thanks for getting back to me on ${company.name}.`,
  ];

  if (asksForTimeOrCall) {
    middleLines.push(
      "Happy to work around your schedule, let me know what time works best on your end."
    );
  } else if (asksForWorkOrLink) {
    middleLines.push(
      "Glad to share my details right away and follow up on the next step you mentioned."
    );
  } else if (asksQuestion) {
    middleLines.push(
      "Happy to share more about that and answer any questions you have."
    );
  } else {
    middleLines.push(
      "Appreciate your reply and happy to follow up on the next steps you mentioned."
    );
  }

  const body = formatSentencesToBody([
    { text: `Hi ${firstName},`, factIds: [], neutral: true },
    ...middleLines.map((text) => ({ text, factIds: [], neutral: false })),
    { text: signOff, factIds: [], neutral: true },
  ]);

  const factCheck = factCheckDraft({ body, allowedFacts });

  return {
    subject,
    body,
    factCheck,
    allowedFacts,
  };
}

/**
 * Generates a suggested reply to a founder's response via Gemini -> Meta -> Rules,
 * counting the founder's reply text as an explicit fact-check source.
 */
export async function suggestReplyWithAi(
  input: SuggestReplyInput
): Promise<SuggestReplyResult> {
  const resolvedSenderName = resolveSenderName(
    input.profile?.name,
    input.sessionUserName
  );
  const founderFirstName = firstNameOf(input.person.name);

  const allowedFacts = buildReplyAllowedFacts({
    profile: input.profile,
    sessionUserName: resolvedSenderName,
    facts: input.facts,
    person: input.person,
    company: input.company,
    replyText: input.replyText,
    baseAllowedFacts: input.allowedFacts,
  });

  const minimalFacts = allowedFacts.map((f) => ({
    id: f.id,
    text: f.text,
    source: f.source,
  }));

  const cleanReply = sanitizeAiPlainText(input.replyText);
  const baseSubject = cleanBaseSubject(
    input.originalSubject,
    input.company.name
  );

  const userPrompt = [
    `FOUNDER_FIRST_NAME: ${founderFirstName}`,
    `SENDER_NAME: ${resolvedSenderName ?? "(none - omit name in sign-off)"}`,
    `ORIGINAL_SUBJECT: ${baseSubject}`,
    `FOUNDER_REPLY_TEXT: ${cleanReply}`,
    "ALLOWED_FACTS:",
    JSON.stringify(minimalFacts),
  ].join("\n");

  const verifiedHolder: {
    value: {
      subject: string;
      body: string;
      factCheck: FactCheckResult;
    } | null;
  } = { value: null };

  const llmRes = await callLlmJson({
    system: REPLY_SUGGEST_SYSTEM_PROMPT,
    user: userPrompt,
    schema: replySuggestResponseSchema,
    signal: input.signal,
    fetchFn: input.fetchFn,
    apiKey: input.apiKey,
    metaApiKey: input.metaApiKey,
    timeoutMs: input.timeoutMs,
    metaTimeoutMs: input.metaTimeoutMs,
    temperature: 0.3,
    validateData: (data) => {
      const subject = sanitizeAiPlainText(data.subject);
      if (!subject || hasDraftCliche(subject)) {
        return { ok: false, reason: "invalid_subject" };
      }

      const rawSentences = data.sentences
        .map((s) => sanitizeAiPlainText(s.text))
        .filter(Boolean);
      if (rawSentences.length < 2 || rawSentences.some(hasDraftCliche)) {
        return { ok: false, reason: "invalid_body" };
      }

      if (founderFirstName !== "there") {
        const escapedFirst = founderFirstName.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );
        const firstLine = rawSentences[0]!;
        if (
          !new RegExp(
            `(?<![a-zA-Z0-9])${escapedFirst}(?![a-zA-Z0-9])`,
            "i"
          ).test(firstLine)
        ) {
          return { ok: false, reason: "missing_founder_greeting" };
        }
      }

      const body = formatSentencesToBody(
        rawSentences.map((text) => ({ text, factIds: [], neutral: false }))
      );

      if (hasPlaceholderCandidateName(body, resolvedSenderName)) {
        return { ok: false, reason: "placeholder_name" };
      }

      const bodyCheck = factCheckDraft({ body, allowedFacts });
      if (!bodyCheck.allBacked) {
        return { ok: false, reason: "grounding_failed" };
      }

      const subjectFacts: AllowedFact[] = [
        ...allowedFacts,
        {
          id: "original-subject",
          text: baseSubject,
          source: "Your answers",
          role: "user_fact",
          value: baseSubject,
        },
      ];
      const subjectCheck = factCheckDraft({
        body: subject.replace(/^re:\s*/i, ""),
        allowedFacts: subjectFacts,
      });
      if (!subjectCheck.allBacked) {
        return { ok: false, reason: "subject_grounding_failed" };
      }

      verifiedHolder.value = { subject, body, factCheck: bodyCheck };
      return { ok: true };
    },
  });

  if (llmRes && verifiedHolder.value) {
    const resolved = verifiedHolder.value;
    return {
      subject: resolved.subject,
      body: resolved.body,
      engine: llmRes.engine,
      factCheck: resolved.factCheck,
      allowedFacts,
    };
  }

  const fallback = buildRulesReplySuggestion({
    replyText: input.replyText,
    originalSubject: input.originalSubject,
    profile: input.profile,
    sessionUserName: resolvedSenderName,
    facts: input.facts,
    person: input.person,
    company: input.company,
    allowedFacts,
  });

  return {
    ...fallback,
    engine: "rules",
  };
}
