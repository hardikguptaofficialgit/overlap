import { z } from "zod";
import {
  type FactCheckResult,
  factCheckDraft,
  splitIntoSentences,
} from "@/lib/draft/factcheck";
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

const REPLY_STOPWORDS = new Set([
  "a",
  "about",
  "all",
  "also",
  "am",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "back",
  "be",
  "been",
  "being",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "doing",
  "done",
  "email",
  "feel",
  "for",
  "free",
  "from",
  "get",
  "getting",
  "glad",
  "good",
  "great",
  "had",
  "has",
  "have",
  "hello",
  "here",
  "hey",
  "hi",
  "how",
  "i",
  "if",
  "in",
  "interesting",
  "into",
  "is",
  "it",
  "its",
  "just",
  "kind",
  "know",
  "let",
  "like",
  "looking",
  "me",
  "message",
  "more",
  "my",
  "need",
  "next",
  "no",
  "not",
  "note",
  "of",
  "on",
  "one",
  "open",
  "or",
  "our",
  "out",
  "over",
  "please",
  "quick",
  "reach",
  "reaching",
  "regarding",
  "reply",
  "right",
  "see",
  "send",
  "share",
  "sharing",
  "so",
  "some",
  "sounds",
  "step",
  "steps",
  "sure",
  "take",
  "tell",
  "thank",
  "thanks",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "thing",
  "things",
  "this",
  "those",
  "through",
  "time",
  "to",
  "up",
  "us",
  "use",
  "used",
  "using",
  "very",
  "want",
  "was",
  "way",
  "we",
  "well",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
  "yours",
]);

const SHORT_TECH_TERMS = new Set(["ai", "ml", "ui", "ux", "db", "go", "ts", "js", "ci", "cd", "qa"]);

function formatNaturalList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function capitalizeLeading(text: string): string {
  if (!text) return text;
  return /^[a-z]/.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function stripTrailingPunctuation(text: string): string {
  return text.replace(/[.!?]+$/, "").trim();
}

function lowercaseLeading(text: string): string {
  if (!text) return text;
  if (/^[A-Z]{2,}/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function extractDayOrTimePhrase(replyText: string): string | null {
  const match = replyText.match(
    /\b(tomorrow|today|next week|this week|this morning|this afternoon|this evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i
  );
  if (!match) return null;
  const raw = match[1]!;
  if (/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(raw)) {
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }
  return raw.toLowerCase();
}

function extractRequestedArtifacts(replyText: string): string[] {
  const matches = replyText.matchAll(
    /\b(github|cv|resume|portfolio|repo|projects?|work|links?|samples?)\b/gi
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    const raw = m[1]!;
    const lower = raw.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    if (lower === "github") out.push("GitHub");
    else if (lower === "cv") out.push("CV");
    else out.push(lower);
  }
  return out;
}

function extractTopicPhrases(
  replyText: string,
  excludeLower: Set<string>
): string[] {
  const clean = sanitizeAiPlainText(replyText);
  const sentences = splitIntoSentences(clean);
  const questionSentences = sentences.filter((s) =>
    /\?|\b(?:what|how|why|when|where|which|who|could you|can you|would you|do you|are you|did you|tell me)\b/i.test(
      s
    )
  );
  const ordered =
    questionSentences.length > 0
      ? [...questionSentences, ...sentences.filter((s) => !questionSentences.includes(s))]
      : sentences;

  const phrases: string[] = [];
  const seenTokens = new Set<string>();

  for (const sentence of ordered) {
    const rawTokens = sentence.split(/\s+/);
    let currentGroup: string[] = [];

    const flushGroup = () => {
      if (currentGroup.length === 0) return;
      const phrase = currentGroup.join(" ");
      phrases.push(phrase);
      currentGroup = [];
    };

    for (const rawTok of rawTokens) {
      const cleaned = rawTok.replace(/^[^A-Za-z0-9+.#/-]+|[^A-Za-z0-9+.#/-]+$/g, "");
      const lower = cleaned.toLowerCase();
      const valid =
        cleaned.length > 0 &&
        !REPLY_STOPWORDS.has(lower) &&
        !excludeLower.has(lower) &&
        (cleaned.length >= 3 || SHORT_TECH_TERMS.has(lower)) &&
        /[a-zA-Z]/.test(cleaned);

      if (!valid || seenTokens.has(lower)) {
        flushGroup();
        continue;
      }

      seenTokens.add(lower);
      currentGroup.push(cleaned);
      if (currentGroup.length >= 2) {
        flushGroup();
      }
      if (phrases.length >= 3) break;
    }
    flushGroup();
    if (phrases.length >= 3) break;
  }

  return phrases.slice(0, 3);
}

function selectRelevantGroundedFacts(
  replyText: string,
  allowedFacts: AllowedFact[]
): {
  proof: string | null;
  skills: string[];
  education: string | null;
  location: string | null;
  interest: string | null;
} {
  const lowerReply = replyText.toLowerCase();
  const replyWords = new Set(
    lowerReply
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !REPLY_STOPWORDS.has(w))
  );

  const proofFact = allowedFacts.find((f) => f.role === "user_proof");
  const asksBuildOrStack =
    /\b(?:stack|tech|tools?|built|build|project|projects|work|architecture|queue|queues|webhook|backend|frontend|system|systems|experience|how did you)\b/i.test(
      replyText
    );
  const proofWords = proofFact
    ? proofFact.value
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !REPLY_STOPWORDS.has(w))
    : [];
  const proofOverlaps = proofWords.some((w) => replyWords.has(w));
  const proof =
    proofFact && (asksBuildOrStack || proofOverlaps)
      ? stripTrailingPunctuation(sanitizeAiPlainText(proofFact.value))
      : null;

  const skillFacts = allowedFacts.filter(
    (f) => f.role === "user_fact" && f.factKind === "skill"
  );
  const matchedSkills = skillFacts
    .filter((f) => lowerReply.includes(f.value.toLowerCase()))
    .map((f) => f.value);
  const skills =
    matchedSkills.length > 0
      ? matchedSkills.slice(0, 2)
      : asksBuildOrStack
        ? skillFacts.slice(0, 2).map((f) => f.value)
        : [];

  const asksEdu =
    /\b(?:college|school|university|degree|education|grad|graduate|graduated|study|studied|iit|nit|bits)\b/i.test(
      replyText
    );
  const eduFact = allowedFacts.find(
    (f) =>
      f.role === "user_fact" &&
      f.factKind === "education" &&
      (asksEdu || lowerReply.includes(f.value.toLowerCase()))
  );

  const asksLoc =
    /\b(?:city|location|relocate|based|office|hybrid|remote|onsite|on-site)\b/i.test(
      replyText
    );
  const locFact = allowedFacts.find(
    (f) =>
      f.role === "user_fact" &&
      f.factKind === "location" &&
      (asksLoc || lowerReply.includes(f.value.toLowerCase()))
  );

  const asksWhyOrSector =
    /\b(?:why|interested|sector|role|team|focus|domain)\b/i.test(replyText);
  const interestFact = allowedFacts.find(
    (f) =>
      (f.role === "user_sector" ||
        (f.role === "user_fact" && f.factKind === "interest")) &&
      (asksWhyOrSector || lowerReply.includes(f.value.toLowerCase()))
  );

  return {
    proof,
    skills,
    education: eduFact?.value ?? null,
    location: locFact?.value ?? null,
    interest: interestFact?.value ?? null,
  };
}

function pickBackedLine(
  candidate: string,
  fallback: string,
  allowedFacts: AllowedFact[]
): string {
  const cleanCandidate = sanitizeAiPlainText(candidate);
  if (factCheckDraft({ body: cleanCandidate, allowedFacts }).allBacked) {
    return cleanCandidate;
  }
  return sanitizeAiPlainText(fallback);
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

  const cleanReply = sanitizeAiPlainText(replyText);
  const asksForTimeOrCall =
    /\b(?:call|chat|meet|slot|time|calendar|schedule|week|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(
      cleanReply
    );
  const requestedArtifacts = extractRequestedArtifacts(cleanReply);
  const asksForWorkOrLink = requestedArtifacts.length > 0;
  const asksQuestion =
    /\?|\b(?:what|how|why|when|where|which|who|could you|can you|would you|do you|are you|did you|tell me)\b/i.test(
      cleanReply
    );

  const dayOrTime = extractDayOrTimePhrase(cleanReply);
  const excludeLower = new Set<string>([
    company.name.toLowerCase(),
    ...requestedArtifacts.map((a) => a.toLowerCase()),
    "call",
    "chat",
    "meet",
    "slot",
    "calendar",
    "schedule",
    "week",
    "tomorrow",
    "today",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ]);
  const topicPhrases = extractTopicPhrases(cleanReply, excludeLower);
  const topicText = formatNaturalList(topicPhrases);
  const relevant = selectRelevantGroundedFacts(cleanReply, allowedFacts);

  const middleLines: string[] = [
    `Thanks for getting back to me on ${company.name}.`,
  ];

  if (asksForWorkOrLink && asksForTimeOrCall) {
    const artifactStr = formatNaturalList(requestedArtifacts);
    const timePart = dayOrTime
      ? `${dayOrTime} works well to connect`
      : "I am happy to work around your schedule";
    middleLines.push(
      pickBackedLine(
        `Glad to share my ${artifactStr} right away, and ${timePart} if you share a slot that fits your end.`,
        "Glad to share my details right away and work around your schedule.",
        allowedFacts
      )
    );
  } else if (asksForWorkOrLink) {
    const artifactStr = formatNaturalList(requestedArtifacts);
    middleLines.push(
      pickBackedLine(
        `Glad to share my ${artifactStr} right away${topicText ? ` along with context on ${topicText}` : ""}.`,
        "Glad to share my details right away and follow up on the next step you mentioned.",
        allowedFacts
      )
    );
  } else if (asksForTimeOrCall) {
    const timePart = dayOrTime
      ? `${capitalizeLeading(dayOrTime)} works well on my end`
      : "Happy to work around your schedule";
    middleLines.push(
      pickBackedLine(
        `${timePart}${topicText ? ` to discuss ${topicText}` : ""}, let me know what slot works best for you.`,
        "Happy to work around your schedule, let me know what time works best on your end.",
        allowedFacts
      )
    );
  }

  if (asksQuestion) {
    const factBits: string[] = [];
    if (relevant.skills.length > 0) {
      factBits.push(`I work with ${formatNaturalList(relevant.skills)}`);
    }
    if (relevant.proof) {
      factBits.push(lowercaseLeading(relevant.proof));
    }
    if (relevant.education) {
      factBits.push(`I studied at ${relevant.education}`);
    }
    if (relevant.location) {
      factBits.push(`I am based in ${relevant.location}`);
    }
    if (relevant.interest && factBits.length === 0) {
      factBits.push(`I am focused on ${relevant.interest}`);
    }

    const topicClause = topicText ? ` regarding ${topicText}` : "";
    const answerClause =
      factBits.length > 0
        ? `Happy to share more about that${topicClause}: ${factBits.join(", and ")}.`
        : topicText
          ? `Happy to share more about that${topicClause} and answer any questions you have.`
          : "Happy to share more about that and answer any questions you have.";

    middleLines.push(
      pickBackedLine(
        answerClause,
        "Happy to share more about that and answer any questions you have.",
        allowedFacts
      )
    );
  } else if (!asksForWorkOrLink && !asksForTimeOrCall) {
    const candidate = topicText
      ? `Appreciate your note on ${topicText}, and happy to follow up whenever helpful.`
      : "Appreciate your reply and happy to follow up on the next steps you mentioned.";
    middleLines.push(
      pickBackedLine(
        candidate,
        "Appreciate your reply and happy to follow up on the next steps you mentioned.",
        allowedFacts
      )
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
