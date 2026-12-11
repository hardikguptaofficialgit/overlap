import { z } from "zod";
import { factCheckDraft, splitIntoSentences } from "@/lib/draft/factcheck";
import type { AllowedFact } from "@/lib/draft/facts";
import {
  CASE_SENSITIVE_STARTUPS,
  STARTUP_NAMES,
  canonicalizeCity,
  canonicalizeEducation,
  findCitiesInText,
  findEducationInText,
  findSkillsInText,
  getSkillPatterns,
} from "@/lib/extract";
import type { Company, MatchReason, Person } from "@/lib/types";
import {
  type AiCallOptions,
  type AiEngine,
  callLlmJson,
  hasDraftCliche,
  sanitizeAiPlainText,
} from "./provider";

export interface WhyFounderInput extends AiCallOptions {
  person: Person;
  company: Company;
  reasons: MatchReason[];
}

export interface WhyFounderResult {
  summary: string;
  engine: AiEngine;
}

const whyFounderResponseSchema = z.object({
  summary: z.string().trim().min(10).max(400),
});

const WHY_FOUNDER_SYSTEM_PROMPT = [
  "Write a 1-2 sentence 'why this founder' summary for a candidate.",
  'Return ONLY valid JSON: {"summary": string}.',
  "Strict grounding rules:",
  "1. When overlapReasons is non-empty, you MUST explicitly mention at least one matched overlap reason (the candidate's overlapping fact such as shared college, company, city, skill, interest, or sector) and connect it to the founder/company.",
  "2. Use ONLY the provided overlap reasons and the founder/company public fields.",
  "3. Every proper noun, school, company, city, skill, year, or number MUST come directly from the provided JSON inputs.",
  "4. Keep it to 1-2 short, plain sentences (under 300 characters). No hype, no cliches, no em dashes or en dashes.",
].join("\n");

const COMMON_SENTENCE_STARTERS = new Set([
  "a",
  "an",
  "the",
  "you",
  "your",
  "both",
  "they",
  "their",
  "this",
  "that",
  "these",
  "there",
  "here",
  "shared",
  "sharing",
  "with",
  "from",
  "at",
  "in",
  "as",
  "for",
  "on",
  "by",
  "to",
  "of",
  "based",
  "built",
  "building",
  "worked",
  "working",
  "studied",
  "previously",
  "currently",
  "leading",
  "focusing",
  "focused",
  "interested",
  "strong",
  "direct",
  "clear",
  "notable",
  "since",
  "beyond",
  "alongside",
  "given",
  "because",
  "while",
  "matching",
  "overlapping",
  "overlap",
  "founder",
  "co-founder",
  "cofounder",
  "his",
  "her",
  "he",
  "she",
  "it",
  "we",
]);

const NON_PROPER_UPPER_WORDS = new Set([
  "i",
  "ai",
  "ml",
  "ui",
  "ux",
  "api",
  "apis",
  "sdk",
  "cli",
  "b2b",
  "b2c",
  "saas",
  "d2c",
  "upi",
  "kyc",
  "gst",
  "ondc",
  "cto",
  "ceo",
  "coo",
  "cfo",
  "vp",
  "pm",
  "sde",
  "swe",
  "founder",
  "co-founder",
  "cofounder",
  "fintech",
  "edtech",
  "healthtech",
  "climate",
  "consumer",
  "commerce",
  "logistics",
  "infra",
  "devtools",
  "india",
  "indian",
  "english",
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildWhyFounderAllowedFacts({
  person,
  company,
  reasons,
}: Pick<WhyFounderInput, "person" | "company" | "reasons">): AllowedFact[] {
  const allowed: AllowedFact[] = [];
  const publicSource = "Company site / public info" as const;

  allowed.push(
    {
      id: "person-name",
      text: `Founder: ${person.name}`,
      source: publicSource,
      role: "person_name",
      value: person.name,
    },
    {
      id: "person-role",
      text: `${person.name} is ${person.role} at ${company.name}`,
      source: publicSource,
      role: "person_role",
      value: person.role,
    },
    {
      id: "company-name",
      text: `Company: ${company.name}`,
      source: publicSource,
      role: "company_name",
      value: company.name,
    },
    {
      id: "company-oneliner",
      text: `${company.name}: ${company.oneLiner}`,
      source: publicSource,
      role: "company_oneliner",
      value: company.oneLiner,
    },
    {
      id: "company-sector",
      text: `${company.name} sector: ${company.sector}`,
      source: publicSource,
      role: "company_sector",
      value: company.sector,
    },
    {
      id: "company-city",
      text: `${company.name} city: ${company.city}`,
      source: publicSource,
      role: "company_city",
      value: company.city,
    },
    {
      id: "company-stage",
      text: `${company.name} stage: ${company.stage}`,
      source: publicSource,
      role: "company_stage",
      value: company.stage,
    }
  );

  if (person.location?.trim()) {
    allowed.push({
      id: "person-location",
      text: `${person.name} is based in ${person.location}`,
      source: publicSource,
      role: "person_location",
      value: person.location,
    });
  }

  if (company.foundedYear) {
    allowed.push({
      id: "company-founded",
      text: `${company.name} founded in ${company.foundedYear}`,
      source: publicSource,
      role: "company_founded",
      value: String(company.foundedYear),
    });
  }

  person.education.forEach((edu, idx) => {
    const details = [edu.degree, edu.school, edu.years]
      .filter(Boolean)
      .join(", ");
    allowed.push({
      id: `person-edu-${idx + 1}`,
      text: `${person.name} education: ${details || edu.school}`,
      source: publicSource,
      role: "person_education",
      value: edu.school,
    });
  });

  person.experience.forEach((exp, idx) => {
    const yearsSuffix = exp.years ? ` (${exp.years})` : "";
    allowed.push({
      id: `person-exp-${idx + 1}`,
      text: `${person.name} worked as ${exp.title} at ${exp.company}${yearsSuffix}`,
      source: publicSource,
      role: "person_experience",
      value: exp.company,
    });
  });

  person.interests.forEach((interest, idx) => {
    allowed.push({
      id: `person-interest-${idx + 1}`,
      text: `${person.name} interest: ${interest}`,
      source: publicSource,
      role: "person_interest",
      value: interest,
    });
  });

  reasons.forEach((reason, idx) => {
    const factKind = reason.kind === "sector" ? "interest" : reason.kind;
    allowed.push(
      {
        id: `overlap-reason-${idx + 1}`,
        text: `${reason.label}: ${reason.userFact} / ${reason.personFact}`,
        source: "Your answers",
        role: "user_fact",
        value: reason.userFact,
        factKind,
      },
      {
        id: `overlap-person-${idx + 1}`,
        text: `${reason.personFact}`,
        source: publicSource,
        role: "user_fact",
        value: reason.personFact,
        factKind,
      }
    );
  });

  return allowed;
}

function buildInputCorpus({
  person,
  company,
  reasons,
}: Pick<WhyFounderInput, "person" | "company" | "reasons">): string {
  return [
    person.name,
    person.role,
    person.location,
    ...person.education.flatMap((e) => [e.school, e.degree ?? "", e.years ?? ""]),
    ...person.experience.flatMap((e) => [e.company, e.title, e.years ?? ""]),
    ...person.interests,
    company.name,
    company.sector,
    company.city,
    company.stage,
    String(company.foundedYear ?? ""),
    company.oneLiner,
    ...reasons.flatMap((r) => [r.userFact, r.personFact, r.label]),
  ]
    .filter(Boolean)
    .join(" | ");
}

function isTokenInCorpus(token: string, corpus: string, allowedFacts: AllowedFact[]): boolean {
  const clean = token.replace(/^[,.'"-]+|[,.'"-]+$/g, "").trim();
  if (!clean || clean.length < 2) return true;
  const lower = clean.toLowerCase();
  if (NON_PROPER_UPPER_WORDS.has(lower)) return true;

  const boundary = new RegExp(
    `(?<![a-zA-Z0-9])${escapeRegExp(clean)}(?![a-zA-Z0-9])`,
    "i"
  );
  if (boundary.test(corpus)) return true;

  const eduKey = canonicalizeEducation(clean);
  if (
    eduKey &&
    allowedFacts.some(
      (f) =>
        canonicalizeEducation(f.value) === eduKey ||
        findEducationInText(f.text).some((e) => canonicalizeEducation(e) === eduKey)
    )
  ) {
    return true;
  }

  const cityKey = canonicalizeCity(clean);
  if (
    cityKey &&
    allowedFacts.some(
      (f) =>
        canonicalizeCity(f.value) === cityKey ||
        findCitiesInText(f.text).some((c) => canonicalizeCity(c) === cityKey)
    )
  ) {
    return true;
  }

  if (
    findSkillsInText(clean).some((skill) => {
      const patterns = getSkillPatterns(skill);
      return allowedFacts.some((f) =>
        patterns.some((p) => p.test(f.text) || p.test(f.value))
      );
    })
  ) {
    return true;
  }

  for (const startup of STARTUP_NAMES) {
    const cs = CASE_SENSITIVE_STARTUPS.has(startup);
    const re = new RegExp(
      `(?<![a-zA-Z0-9])${escapeRegExp(startup)}(?![a-zA-Z0-9])`,
      cs ? "" : "i"
    );
    if (re.test(clean) && re.test(corpus)) {
      return true;
    }
  }

  return false;
}

function summaryMentionsReason(summary: string, reason: MatchReason): boolean {
  const targets =
    reason.kind === "education" ||
    reason.kind === "location" ||
    reason.kind === "company"
      ? [reason.userFact, reason.personFact]
      : [reason.userFact];

  for (const target of targets.map((t) => t.trim()).filter(Boolean)) {
    const re = new RegExp(
      `(?<![a-zA-Z0-9])${escapeRegExp(target)}(?![a-zA-Z0-9])`,
      target.length <= 3 ? "" : "i"
    );
    if (re.test(summary)) return true;

    if (
      reason.kind === "skill" &&
      getSkillPatterns(target).some((p) => p.test(summary))
    ) {
      return true;
    }

    if (reason.kind === "location") {
      const key = canonicalizeCity(target);
      if (
        key &&
        findCitiesInText(summary).some((c) => canonicalizeCity(c) === key)
      ) {
        return true;
      }
    }

    if (reason.kind === "education") {
      const key = canonicalizeEducation(target);
      if (
        key &&
        findEducationInText(summary).some((e) => canonicalizeEducation(e) === key)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Validates that a candidate summary is 1-2 sentences, references at least one
 * overlap reason when overlaps exist, and every proper noun or factual entity
 * appears in the overlap reasons or founder public inputs.
 */
export function validateWhyFounderSummary(
  rawSummary: string,
  input: Pick<WhyFounderInput, "person" | "company" | "reasons">
): { ok: true; summary: string } | { ok: false; reason: string } {
  const summary = sanitizeAiPlainText(rawSummary);
  if (!summary || summary.length < 10 || summary.length > 400) {
    return { ok: false, reason: "invalid_length" };
  }
  if (hasDraftCliche(summary)) {
    return { ok: false, reason: "cliche" };
  }

  const sentences = splitIntoSentences(summary);
  if (sentences.length < 1 || sentences.length > 2) {
    return { ok: false, reason: "sentence_count" };
  }

  if (
    input.reasons.length > 0 &&
    !input.reasons.some((reason) => summaryMentionsReason(summary, reason))
  ) {
    return { ok: false, reason: "missing_overlap_reason" };
  }

  const allowedFacts = buildWhyFounderAllowedFacts(input);
  const check = factCheckDraft({ body: summary, allowedFacts });
  if (!check.allBacked) {
    return { ok: false, reason: "grounding_failed" };
  }

  const corpus = buildInputCorpus(input);
  for (const sentence of sentences) {
    const tokens = sentence.split(/\s+/);
    for (let i = 0; i < tokens.length; i += 1) {
      const cleaned = tokens[i]!.replace(/^[(["']+|[),.!?:;"']+$/g, "");
      if (!/^[A-Z][A-Za-z0-9&.'-]{1,}$/.test(cleaned)) continue;
      if (i === 0 && COMMON_SENTENCE_STARTERS.has(cleaned.toLowerCase())) {
        continue;
      }
      // Handle possessives like "Razorpay's"
      const stem = cleaned.replace(/'s$/i, "");
      if (!isTokenInCorpus(stem, corpus, allowedFacts)) {
        return { ok: false, reason: `ungrounded_token:${stem}` };
      }
    }
  }

  return { ok: true, summary };
}

function lowercaseLeading(value: string): string {
  if (!value) return "";
  if (/^[A-Z]{2,}/.test(value)) return value;
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function formatOverlapReasonForSummary(reason: MatchReason): string {
  const label = reason.label.trim();
  const userFact = reason.userFact.trim();
  if (!userFact) return label;
  const escaped = escapeRegExp(userFact);
  const re = new RegExp(`(?<![a-zA-Z0-9])${escaped}(?![a-zA-Z0-9])`, "i");
  if (re.test(label)) {
    return label;
  }
  return `${label} (${userFact})`;
}

/**
 * Deterministic 1-2 sentence fallback built strictly from top overlap reasons
 * and founder/company public fields.
 */
export function buildRulesWhyFounderSummary({
  person,
  company,
  reasons,
}: Pick<WhyFounderInput, "person" | "company" | "reasons">): string {
  const top = reasons.slice(0, 2);
  if (top.length === 0) {
    const oneLiner = company.oneLiner.trim().replace(/[.!?]+$/, "");
    return oneLiner
      ? `${person.name} is ${person.role} at ${company.name}, building ${lowercaseLeading(oneLiner)} in ${company.city}.`
      : `${person.name} is ${person.role} at ${company.name} in ${company.sector} (${company.city}).`;
  }

  const reasonLabels = top.map(formatOverlapReasonForSummary);
  const overlapText =
    reasonLabels.length === 1
      ? reasonLabels[0]!
      : `${reasonLabels[0]!} and ${reasonLabels[1]!}`;

  const firstSentence = `${person.name} (${person.role} at ${company.name}) overlaps with you on ${overlapText}.`;
  const oneLiner = company.oneLiner.trim().replace(/[.!?]+$/, "");
  if (oneLiner && firstSentence.length + oneLiner.length < 260) {
    return `${firstSentence} ${company.name} is focused on ${lowercaseLeading(oneLiner)}.`;
  }
  return firstSentence;
}

/**
 * Generates a grounded 1-2 sentence "why this founder" summary via Gemini -> Meta -> Rules.
 */
export async function generateWhyFounderSummary(
  input: WhyFounderInput
): Promise<WhyFounderResult> {
  const { person, company, reasons } = input;

  const promptPayload = {
    overlapReasons: reasons.map((r) => ({
      kind: r.kind,
      userFact: r.userFact,
      personFact: r.personFact,
      label: r.label,
    })),
    founder: {
      name: person.name,
      role: person.role,
      location: person.location,
      education: person.education,
      experience: person.experience,
      interests: person.interests,
    },
    company: {
      name: company.name,
      sector: company.sector,
      city: company.city,
      stage: company.stage,
      foundedYear: company.foundedYear,
      oneLiner: company.oneLiner,
    },
  };

  let verifiedSummary: string | null = null;

  const llmRes = await callLlmJson({
    system: WHY_FOUNDER_SYSTEM_PROMPT,
    user: JSON.stringify(promptPayload),
    schema: whyFounderResponseSchema,
    signal: input.signal,
    fetchFn: input.fetchFn,
    apiKey: input.apiKey,
    metaApiKey: input.metaApiKey,
    timeoutMs: input.timeoutMs,
    metaTimeoutMs: input.metaTimeoutMs,
    temperature: 0.2,
    validateData: (data) => {
      const checked = validateWhyFounderSummary(data.summary, {
        person,
        company,
        reasons,
      });
      if (!checked.ok) {
        return { ok: false, reason: checked.reason };
      }
      verifiedSummary = checked.summary;
      return { ok: true };
    },
  });

  if (llmRes && verifiedSummary) {
    return {
      summary: verifiedSummary,
      engine: llmRes.engine,
    };
  }

  return {
    summary: buildRulesWhyFounderSummary({ person, company, reasons }),
    engine: "rules",
  };
}
