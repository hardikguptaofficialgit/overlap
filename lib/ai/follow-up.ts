import { z } from "zod";
import { type FactCheckResult, factCheckDraft } from "@/lib/draft/factcheck";
import { type AllowedFact, buildAllowedFacts } from "@/lib/draft/facts";
import { formatSentencesToBody } from "@/lib/draft/template";
import type {
  Company,
  DraftSentence,
  Fact,
  Person,
  Profile,
} from "@/lib/types";
import {
  type AiCallOptions,
  type AiEngine,
  callLlmJson,
  hasDraftCliche,
  hasPlaceholderCandidateName,
  resolveSenderName,
  sanitizeAiPlainText,
} from "./provider";

export type FollowUpDay = 3 | 7;

export interface GenerateFollowUpInput extends AiCallOptions {
  day: FollowUpDay;
  originalSubject: string;
  originalBody?: string;
  profile: Profile | null;
  sessionUserName?: string | null;
  facts: Fact[];
  person: Person;
  company: Company;
  allowedFacts?: AllowedFact[];
}

export interface GenerateFollowUpResult {
  day: FollowUpDay;
  subject: string;
  body: string;
  sentences: DraftSentence[];
  engine: AiEngine;
  factCheck: FactCheckResult;
  allowedFacts: AllowedFact[];
}

const followUpResponseSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  sentences: z
    .array(
      z.object({
        text: z.string().trim().min(2).max(500),
      })
    )
    .min(2)
    .max(5),
});

const FOLLOW_UP_SYSTEM_PROMPT = [
  "Write a short, polite follow-up email nudge to an Indian startup founder.",
  'Return ONLY valid JSON: {"subject": string, "sentences": [{"text": string}]}.',
  "Strict grounding rules:",
  "1. Keep it short (3-4 sentences total including greeting and sign-off).",
  "2. Reference the original draft subject (for example in Re: <original subject> or in the opening line).",
  "3. Use ONLY facts present in ALLOWED_FACTS. Do NOT introduce any new companies, colleges, cities, skills, years, or metrics.",
  "4. No cliches like 'hope this email finds you well', 'circle back', or 'touching base'. No em dashes or en dashes.",
  "5. Greet the founder by first name (FOUNDER_FIRST_NAME) and sign off with SENDER_NAME if provided; if SENDER_NAME is none, end with 'Best regards' with NO name line. Never write 'Candidate' or '[Your Name]'.",
].join("\n");

function cleanBaseSubject(raw: string, fallbackCompany: string): string {
  const cleaned = sanitizeAiPlainText(raw).replace(/^re:\s*/i, "").trim();
  return cleaned || fallbackCompany;
}

function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "there";
}

function toDraftSentences(
  body: string,
  factCheck: FactCheckResult
): DraftSentence[] {
  return factCheck.sentences.map((s) => ({
    text: s.text,
    factIds: s.factIds,
    neutral: s.factIds.length === 0,
  }));
}

/**
 * Builds a deterministic, grounded Day-3 or Day-7 follow-up draft referencing
 * the original draft subject with zero new unsupported facts.
 */
export function buildRulesFollowUp({
  day,
  originalSubject,
  profile,
  sessionUserName,
  facts,
  person,
  company,
  allowedFacts: providedAllowedFacts,
}: Pick<
  GenerateFollowUpInput,
  | "day"
  | "originalSubject"
  | "profile"
  | "sessionUserName"
  | "facts"
  | "person"
  | "company"
  | "allowedFacts"
>): Omit<GenerateFollowUpResult, "engine"> {
  const allowedFacts =
    providedAllowedFacts ??
    buildAllowedFacts({ profile, facts, person, company, sessionUserName });

  const baseSubject = cleanBaseSubject(originalSubject, company.name);
  const subject = sanitizeAiPlainText(`Re: ${baseSubject}`).slice(0, 140);
  const firstName = firstNameOf(person.name);
  const userName = resolveSenderName(profile?.name, sessionUserName);
  const signOff = userName ? `Best, ${userName}` : "Best regards";

  // Quote original subject in the opening only if it passes fact-check cleanly
  const subjectRefPasses = factCheckDraft({
    body: `Following up on "${baseSubject}" regarding ${company.name}.`,
    allowedFacts,
  }).allBacked;

  const opener =
    day === 3
      ? subjectRefPasses
        ? `Following up on my earlier note "${baseSubject}" regarding ${company.name}.`
        : `Following up on my earlier email regarding ${company.name}.`
      : subjectRefPasses
        ? `One last brief follow-up on my note "${baseSubject}" about ${company.name}.`
        : `One last brief follow-up on my earlier note about ${company.name}.`;

  const ask =
    day === 3
      ? "Would love to know if you have 10 minutes this week for a quick chat."
      : "No worries at all if things are busy right now, feel free to pass if the timing is off.";

  const sentencesDraft: DraftSentence[] = [
    { text: `Hi ${firstName},`, factIds: [], neutral: true },
    { text: sanitizeAiPlainText(opener), factIds: [], neutral: false },
    { text: ask, factIds: [], neutral: true },
    { text: signOff, factIds: [], neutral: true },
  ];

  const body = formatSentencesToBody(sentencesDraft);
  const factCheck = factCheckDraft({ body, allowedFacts });

  return {
    day,
    subject,
    body,
    sentences: toDraftSentences(body, factCheck),
    factCheck,
    allowedFacts,
  };
}

/**
 * Generates a grounded Day-3 or Day-7 follow-up draft via Gemini -> Meta -> Rules.
 */
export async function generateFollowUpWithAi(
  input: GenerateFollowUpInput
): Promise<GenerateFollowUpResult> {
  const resolvedSenderName = resolveSenderName(
    input.profile?.name,
    input.sessionUserName
  );
  const founderFirstName = firstNameOf(input.person.name);
  const allowedFacts =
    input.allowedFacts ??
    buildAllowedFacts({
      profile: input.profile,
      facts: input.facts,
      person: input.person,
      company: input.company,
      sessionUserName: resolvedSenderName,
    });

  const baseSubject = cleanBaseSubject(
    input.originalSubject,
    input.company.name
  );
  const minimalFacts = allowedFacts.map((f) => ({
    id: f.id,
    text: f.text,
    source: f.source,
  }));

  const dayGuidance =
    input.day === 3
      ? "Day 3 follow-up: polite short nudge referencing the original note, brief 10-minute chat ask."
      : "Day 7 follow-up: final short respectful nudge referencing the original note, easy out if timing is off.";

  const userPrompt = [
    `FOLLOW_UP_DAY: ${input.day}`,
    `FOUNDER_FIRST_NAME: ${founderFirstName}`,
    `SENDER_NAME: ${resolvedSenderName ?? "(none - omit name in sign-off)"}`,
    `GUIDANCE: ${dayGuidance}`,
    `ORIGINAL_SUBJECT: ${baseSubject}`,
    "ALLOWED_FACTS:",
    JSON.stringify(minimalFacts),
  ].join("\n");

  const verifiedHolder: {
    value: {
      subject: string;
      body: string;
      sentences: DraftSentence[];
      factCheck: FactCheckResult;
    } | null;
  } = { value: null };

  const llmRes = await callLlmJson({
    system: FOLLOW_UP_SYSTEM_PROMPT,
    user: userPrompt,
    schema: followUpResponseSchema,
    signal: input.signal,
    fetchFn: input.fetchFn,
    apiKey: input.apiKey,
    metaApiKey: input.metaApiKey,
    timeoutMs: input.timeoutMs,
    metaTimeoutMs: input.metaTimeoutMs,
    temperature: 0.4,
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

      const body = formatSentencesToBody(
        rawSentences.map((text) => ({ text, factIds: [], neutral: false }))
      );

      if (hasPlaceholderCandidateName(body, resolvedSenderName)) {
        return { ok: false, reason: "placeholder_name" };
      }

      // Must reference original subject in subject or body
      const baseLower = baseSubject.toLowerCase();
      const referencesOriginal =
        subject.toLowerCase().includes(baseLower) ||
        body.toLowerCase().includes(baseLower);
      if (!referencesOriginal) {
        return { ok: false, reason: "missing_original_subject_ref" };
      }

      const bodyCheck = factCheckDraft({ body, allowedFacts });
      if (!bodyCheck.allBacked) {
        return { ok: false, reason: "grounding_failed" };
      }

      // Subject must not introduce facts not in allowedFacts or originalSubject
      const subjectFacts = [
        ...allowedFacts,
        {
          id: "original-subject",
          text: baseSubject,
          source: "Your answers" as const,
          role: "user_fact" as const,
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

      verifiedHolder.value = {
        subject,
        body,
        sentences: toDraftSentences(body, bodyCheck),
        factCheck: bodyCheck,
      };
      return { ok: true };
    },
  });

  if (llmRes && verifiedHolder.value) {
    const resolved = verifiedHolder.value;
    return {
      day: input.day,
      subject: resolved.subject,
      body: resolved.body,
      sentences: resolved.sentences,
      engine: llmRes.engine,
      factCheck: resolved.factCheck,
      allowedFacts,
    };
  }

  const fallback = buildRulesFollowUp({
    day: input.day,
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
