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
import type { DraftSentence } from "@/lib/types";
import type { AllowedFact } from "./facts";

export type SentenceCheckStatus = "supported" | "neutral" | "unsupported";

export interface FactCheckedSentence {
  text: string;
  status: SentenceCheckStatus;
  factIds: string[];
  facts: AllowedFact[];
  offendingPhrases: string[];
  reason: string;
}

export interface FactCheckResult {
  sentences: FactCheckedSentence[];
  supportedCount: number;
  neutralCount: number;
  unsupportedCount: number;
  allBacked: boolean;
  pillLabel: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function boundaryRegex(phrase: string, caseSensitive = false): RegExp {
  const escaped = escapeRegExp(phrase);
  return new RegExp(
    `(?<![a-zA-Z0-9])${escaped}(?![a-zA-Z0-9])`,
    caseSensitive ? "" : "i"
  );
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeCompanyName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,()'"’&-]+/g, " ")
    .replace(
      /\b(?:pvt|private|ltd|limited|inc|llc|corp|corporation|technologies|technology|tech|labs|india)\b/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

const PROTECTED_ABBREVIATIONS = new Set([
  "dr.",
  "mr.",
  "ms.",
  "mrs.",
  "prof.",
  "st.",
  "vs.",
  "e.g.",
  "i.e.",
  "etc.",
  "b.tech.",
  "b.e.",
  "b.sc.",
  "b.com.",
  "m.tech.",
  "m.sc.",
  "ph.d.",
  "u.s.",
  "u.k.",
  "node.js",
  "next.js",
  "vue.js",
  "express.js",
  "nest.js",
  "react.js",
  "d3.js",
  "three.js",
]);

/** Splits an email body into readable sentences while keeping abbreviations and decimals intact. */
export function splitIntoSentences(body: string): string[] {
  const lines = body
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const sentences: string[] = [];

  for (const line of lines) {
    let start = 0;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch !== "." && ch !== "!" && ch !== "?") continue;

      const next = line[i + 1];
      if (next !== undefined && !/\s/.test(next)) continue;

      // Check decimal like 8.9
      const prev = line[i - 1];
      if (ch === "." && prev && /\d/.test(prev) && next && /\d/.test(next)) {
        continue;
      }

      // Check known abbreviations or .js frameworks ending at i
      const segmentBefore = line.slice(start, i + 1);
      const lastWordMatch = segmentBefore.match(/([A-Za-z0-9.]+)$/);
      const lastWord = lastWordMatch ? lastWordMatch[1].toLowerCase() : "";
      if (ch === "." && PROTECTED_ABBREVIATIONS.has(lastWord)) {
        continue;
      }

      // Check if followed by whitespace + sentence start
      const rest = line.slice(i + 1);
      if (/^\s+[A-Z0-9"'(]/.test(rest)) {
        const piece = line.slice(start, i + 1).trim();
        if (piece) sentences.push(piece);
        const leadingSpace = rest.match(/^\s+/)?.[0].length ?? 0;
        start = i + 1 + leadingSpace;
      }
    }

    const tail = line.slice(start).trim();
    if (tail) {
      sentences.push(tail);
    }
  }

  return sentences;
}

const GREETING_STOP_NEXT = new Set([
  "from",
  "at",
  "in",
  "to",
  "for",
  "with",
  "about",
  "on",
  "there",
]);

function isPureGreeting(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (/^(?:hi|hello|hey|dear)\s+(?:there|team|everyone)[,!.]?$/i.test(trimmed)) {
    return true;
  }
  const match = trimmed.match(
    /^(?:hi|hello|hey|dear)\s+([A-Za-z][A-Za-z.'-]*)(?:\s+([A-Za-z][A-Za-z.'-]*))?[,!.]?$/i
  );
  if (!match) return false;
  const firstWord = match[1]?.toLowerCase() ?? "";
  const secondWord = match[2]?.toLowerCase() ?? "";
  if (GREETING_STOP_NEXT.has(firstWord)) return false;
  if (secondWord && GREETING_STOP_NEXT.has(secondWord)) return false;
  return true;
}

function isPureSignOff(sentence: string, userNameTokens: Set<string>): boolean {
  const trimmed = sentence.trim();
  const signOffMatch = trimmed.match(
    /^(?:thanks|thank you|best|warm regards|best regards|regards|cheers|sincerely|warmly)(?:,\s*([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*)?))?[,!.]?$/i
  );
  if (signOffMatch) {
    const signedName = signOffMatch[1]?.trim().toLowerCase() ?? "";
    if (signedName === "candidate" && !userNameTokens.has("candidate")) {
      return false;
    }
    return true;
  }
  const cleanName = trimmed.replace(/[,!.]/g, "").trim().toLowerCase();
  if (cleanName && userNameTokens.has(cleanName)) {
    return true;
  }
  return false;
}

const NON_ENTITY_CAPITAL_WORDS = new Set([
  "i",
  "i'm",
  "i've",
  "i'll",
  "i'd",
  "we",
  "you",
  "he",
  "she",
  "they",
  "it",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
  "jan",
  "feb",
  "mar",
  "apr",
  "jun",
  "jul",
  "aug",
  "sep",
  "sept",
  "oct",
  "nov",
  "dec",
  "india",
  "indian",
  "english",
  "hindi",
  "api",
  "apis",
  "sdk",
  "cli",
  "ui",
  "ux",
  "ai",
  "ml",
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
  "cgpa",
  "gpa",
  "b.tech",
  "m.tech",
  "mba",
  "phd",
  "fintech",
  "edtech",
  "healthtech",
  "climate",
  "consumer",
  "commerce",
  "logistics",
  "infra",
  "devtools",
  "developer",
  "tools",
  "hi",
  "hello",
  "hey",
  "dear",
  "thanks",
  "best",
  "regards",
  "cheers",
]);

const CONVERSATIONAL_DURATION_RE =
  /^\d+\s*-?\s*(?:min|mins|minute|minutes|week|weeks|day|days)$/i;

function extractNumericClaims(sentence: string): {
  years: string[];
  numbers: string[];
} {
  const years = Array.from(
    new Set(sentence.match(/\b(?:19|20)\d{2}\b/g) ?? [])
  );
  const yearSet = new Set(years);

  const numbers: string[] = [];
  // Strip harmless meeting durations like "10 minutes" or "15-minute" in asks
  const scrubbed = sentence.replace(
    /\b\d+\s*-?\s*(?:min|mins|minute|minutes)\b/gi,
    " "
  );

  const matches =
    scrubbed.matchAll(
      /(?:[₹$€£]\s*)?\b\d+(?:[.,]\d+)?(?:\s*(?:k|m|b|cr|crore|crores|lakh|lakhs|million|billion|%|x|\+))?|\b\d+(?:[.,]\d+)?\/\d+\b/gi
    ) ?? [];

  for (const match of matches) {
    const raw = match[0].trim();
    if (!raw || yearSet.has(raw) || CONVERSATIONAL_DURATION_RE.test(raw)) {
      continue;
    }
    numbers.push(raw);
  }

  return { years, numbers: Array.from(new Set(numbers)) };
}

function findFactMatchingTextPhrase(
  phrase: string,
  allowedFacts: AllowedFact[],
  caseSensitive = false
): AllowedFact | undefined {
  const re = boundaryRegex(phrase, caseSensitive);
  return (
    allowedFacts.find((fact) => re.test(fact.value)) ??
    allowedFacts.find((fact) => re.test(fact.text))
  );
}

function findFactMatchingEducation(
  school: string,
  allowedFacts: AllowedFact[]
): AllowedFact | undefined {
  const targetKey = canonicalizeEducation(school);
  if (!targetKey) return undefined;
  return allowedFacts.find((fact) => {
    if (canonicalizeEducation(fact.value) === targetKey) return true;
    const found = findEducationInText(fact.text);
    return found.some((item) => canonicalizeEducation(item) === targetKey);
  });
}

function findFactMatchingCity(
  city: string,
  allowedFacts: AllowedFact[]
): AllowedFact | undefined {
  const targetKey = canonicalizeCity(city);
  if (!targetKey) return undefined;
  return allowedFacts.find((fact) => {
    if (canonicalizeCity(fact.value) === targetKey) return true;
    const found = findCitiesInText(fact.text);
    return found.some((item) => canonicalizeCity(item) === targetKey);
  });
}

function findFactMatchingSkill(
  skill: string,
  allowedFacts: AllowedFact[]
): AllowedFact | undefined {
  const patterns = getSkillPatterns(skill);
  return (
    allowedFacts.find((fact) => patterns.some((p) => p.test(fact.value))) ??
    allowedFacts.find((fact) => patterns.some((p) => p.test(fact.text)))
  );
}

function findFactMatchingOrg(
  org: string,
  allowedFacts: AllowedFact[]
): AllowedFact | undefined {
  const direct = findFactMatchingTextPhrase(org, allowedFacts, false);
  if (direct) return direct;

  const eduMatch = findFactMatchingEducation(org, allowedFacts);
  if (eduMatch) return eduMatch;

  const cityMatch = findFactMatchingCity(org, allowedFacts);
  if (cityMatch) return cityMatch;

  const normOrg = normalizeCompanyName(org);
  if (normOrg.length >= 3) {
    return allowedFacts.find((fact) => {
      const normVal = normalizeCompanyName(fact.value);
      return normVal === normOrg;
    });
  }
  return undefined;
}

function collectKnownNameTokens(allowedFacts: AllowedFact[]): Set<string> {
  const tokens = new Set<string>();
  for (const fact of allowedFacts) {
    if (fact.role === "person_name" || fact.role === "user_name") {
      const full = fact.value.trim().toLowerCase();
      if (full) tokens.add(full);
      for (const part of full.split(/\s+/)) {
        if (part.length >= 2) tokens.add(part);
      }
    }
  }
  return tokens;
}

function extractCapitalizedOrgCandidates(
  sentence: string,
  nameTokens: Set<string>,
  alreadyCheckedLower: Set<string>
): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  function addCandidate(raw: string) {
    const cleaned = raw.replace(/^[,.'"-]+|[,.'"-]+$/g, "").trim();
    if (!cleaned || cleaned.length < 2) return;
    const lower = cleaned.toLowerCase();
    if (
      NON_ENTITY_CAPITAL_WORDS.has(lower) ||
      nameTokens.has(lower) ||
      alreadyCheckedLower.has(lower) ||
      seen.has(lower)
    ) {
      return;
    }
    seen.add(lower);
    candidates.push(cleaned);
  }

  // 1. Context-triggered org/school phrases ("at Google", "from Stanford", "worked at Acme Labs")
  const contextRe =
    /\b(?:at|from|with|joined|left|interned at|worked at|studied at|graduated from|alumni of|alumnus of|student at|@)\s+([A-Z][A-Za-z0-9&.'-]*(?:\s+(?:[A-Z][A-Za-z0-9&.'-]*|of|and|for|&)){0,3})/g;
  for (const match of sentence.matchAll(contextRe)) {
    if (match[1]) addCandidate(match[1]);
  }

  // 2. Multi-word capitalised phrases anywhere ("Goldman Sachs", "Delhi University")
  const multiWordRe =
    /\b([A-Z][A-Za-z0-9&.'-]+(?:\s+(?:of|and|for|&))?\s+[A-Z][A-Za-z0-9&.'-]+(?:\s+[A-Z][A-Za-z0-9&.'-]+){0,2})\b/g;
  for (const match of sentence.matchAll(multiWordRe)) {
    if (match[1]) {
      const words = match[1].split(/\s+/);
      // Skip if first word is a greeting starter like "Hi Harshil"
      if (!NON_ENTITY_CAPITAL_WORDS.has(words[0]!.toLowerCase())) {
        addCandidate(match[1]);
      }
    }
  }

  // 3. Non-sentence-initial single capitalised words ("I worked with Stripe recently")
  const tokens = sentence.split(/\s+/);
  for (let i = 1; i < tokens.length; i += 1) {
    const rawTok = tokens[i]!.replace(/^[(["']+|[),.!?:;"']+$/g, "");
    if (!/^[A-Z][A-Za-z0-9&.'-]{1,}$/.test(rawTok)) continue;
    // Skip if preceded by punctuation ending a clause/quote where normal words capitalise
    const prev = tokens[i - 1] ?? "";
    if (/[.!?]$/.test(prev)) continue;
    addCandidate(rawTok);
  }

  return candidates;
}

function checkUserEditedSentence(
  sentence: string,
  allowedFacts: AllowedFact[],
  nameTokens: Set<string>,
  userNameTokens: Set<string>
): FactCheckedSentence {
  if (isPureGreeting(sentence) || isPureSignOff(sentence, userNameTokens)) {
    return {
      text: sentence,
      status: "neutral",
      factIds: [],
      facts: [],
      offendingPhrases: [],
      reason: "Greeting or sign-off.",
    };
  }

  const matchedFactIds = new Set<string>();
  const offendingPhrases: string[] = [];
  const alreadyCheckedLower = new Set<string>();

  function markOffending(phrase: string) {
    if (
      !offendingPhrases.some(
        (existing) => existing.toLowerCase() === phrase.toLowerCase()
      )
    ) {
      offendingPhrases.push(phrase);
    }
  }

  // 1. Years & numeric claims
  const { years, numbers } = extractNumericClaims(sentence);
  for (const year of years) {
    alreadyCheckedLower.add(year);
    const hit = findFactMatchingTextPhrase(year, allowedFacts, false);
    if (hit) {
      matchedFactIds.add(hit.id);
    } else {
      markOffending(year);
    }
  }

  for (const num of numbers) {
    alreadyCheckedLower.add(num.toLowerCase());
    const normalizedNum = num.replace(/,/g, "");
    const hit = allowedFacts.find((fact) => {
      const textNoComma = fact.text.replace(/,/g, "").toLowerCase();
      return textNoComma.includes(normalizedNum.toLowerCase());
    });
    if (hit) {
      matchedFactIds.add(hit.id);
    } else {
      markOffending(num);
    }
  }

  // 2. Skills (dictionary + aliases)
  const skills = findSkillsInText(sentence);
  for (const skill of skills) {
    alreadyCheckedLower.add(skill.toLowerCase());
    const hit = findFactMatchingSkill(skill, allowedFacts);
    if (hit) {
      matchedFactIds.add(hit.id);
    } else {
      markOffending(skill);
    }
  }

  // 3. Cities (dictionary + aliases)
  const cities = findCitiesInText(sentence);
  for (const city of cities) {
    alreadyCheckedLower.add(city.toLowerCase());
    // Also mark aliases like Bangalore / Bombay as checked
    if (city === "Bengaluru") alreadyCheckedLower.add("bangalore");
    if (city === "Mumbai") alreadyCheckedLower.add("bombay");
    if (city === "Gurugram") alreadyCheckedLower.add("gurgaon");
    if (city === "Delhi") alreadyCheckedLower.add("new delhi");
    const hit = findFactMatchingCity(city, allowedFacts);
    if (hit) {
      matchedFactIds.add(hit.id);
    } else {
      markOffending(city);
    }
  }

  // 4. Known schools (dictionary + aliases)
  const schools = findEducationInText(sentence);
  for (const school of schools) {
    alreadyCheckedLower.add(school.toLowerCase());
    const hit = findFactMatchingEducation(school, allowedFacts);
    if (hit) {
      matchedFactIds.add(hit.id);
    } else {
      markOffending(school);
    }
  }

  // 5. Known startups from dataset
  for (const startup of STARTUP_NAMES) {
    const caseSensitive = CASE_SENSITIVE_STARTUPS.has(startup);
    const re = boundaryRegex(startup, caseSensitive);
    if (re.test(sentence)) {
      alreadyCheckedLower.add(startup.toLowerCase());
      const hit = findFactMatchingOrg(startup, allowedFacts);
      if (hit) {
        matchedFactIds.add(hit.id);
      } else {
        markOffending(startup);
      }
    }
  }

  // 6. General capitalised org / school names
  const orgCandidates = extractCapitalizedOrgCandidates(
    sentence,
    nameTokens,
    alreadyCheckedLower
  );
  for (const candidate of orgCandidates) {
    // Skip if a sub-token was already checked as a skill/city/school/startup
    const candidateLower = candidate.toLowerCase();
    if (alreadyCheckedLower.has(candidateLower)) continue;
    // Skip if candidate is actually a skill alias (like "TS" or "Go" or "Node")
    if (findSkillsInText(candidate).length > 0) continue;
    if (findCitiesInText(candidate).length > 0) continue;
    if (findEducationInText(candidate).length > 0) {
      const eduHit = findFactMatchingEducation(candidate, allowedFacts);
      if (eduHit) {
        matchedFactIds.add(eduHit.id);
      } else {
        markOffending(candidate);
      }
      continue;
    }

    const hit = findFactMatchingOrg(candidate, allowedFacts);
    if (hit) {
      matchedFactIds.add(hit.id);
    } else {
      markOffending(candidate);
    }
  }

  // 7. Saved interests, sectors, proof-of-work, and custom user facts present verbatim in sentence
  for (const fact of allowedFacts) {
    if (
      fact.role !== "user_fact" &&
      fact.role !== "user_sector" &&
      fact.role !== "user_proof" &&
      fact.role !== "person_interest" &&
      fact.role !== "company_sector"
    ) {
      continue;
    }
    const val = fact.value.trim();
    if (val.length < 2) continue;
    const re = boundaryRegex(val, val.length <= 3);
    if (re.test(sentence)) {
      matchedFactIds.add(fact.id);
    }
  }

  const factMap = new Map(allowedFacts.map((f) => [f.id, f]));
  const resolvedFacts = Array.from(matchedFactIds)
    .map((id) => factMap.get(id))
    .filter((f): f is AllowedFact => Boolean(f));

  if (offendingPhrases.length > 0) {
    return {
      text: sentence,
      status: "unsupported",
      factIds: [],
      facts: [],
      offendingPhrases,
      reason: `Not found in your profile or public founder info: ${offendingPhrases.join(", ")}`,
    };
  }

  if (resolvedFacts.length > 0) {
    return {
      text: sentence,
      status: "supported",
      factIds: resolvedFacts.map((f) => f.id),
      facts: resolvedFacts,
      offendingPhrases: [],
      reason: `Backed by ${resolvedFacts.map((f) => f.source).join(", ")}.`,
    };
  }

  return {
    text: sentence,
    status: "neutral",
    factIds: [],
    facts: [],
    offendingPhrases: [],
    reason: "Conversational sentence with no factual claim.",
  };
}

/**
 * Checks every sentence of a draft body against the allowed facts set.
 * Generated sentences with valid factIds pass directly; user-edited sentences
 * undergo explicit entity verification (capitalised orgs/schools, years, numbers,
 * skills, and cities).
 */
export function factCheckDraft({
  body,
  allowedFacts,
  generatedSentences,
}: {
  body: string;
  allowedFacts: AllowedFact[];
  generatedSentences?: DraftSentence[];
}): FactCheckResult {
  const split = splitIntoSentences(body);
  const factMap = new Map(allowedFacts.map((fact) => [fact.id, fact]));
  const nameTokens = collectKnownNameTokens(allowedFacts);
  const userNameTokens = new Set(
    allowedFacts
      .filter((f) => f.role === "user_name")
      .flatMap((f) => {
        const lower = f.value.trim().toLowerCase();
        return [lower, ...lower.split(/\s+/)];
      })
      .filter(Boolean)
  );

  const generatedMap = new Map<string, DraftSentence>();
  for (const gen of generatedSentences ?? []) {
    const key = normalizeWhitespace(gen.text);
    if (key && !generatedMap.has(key)) {
      generatedMap.set(key, gen);
    }
  }

  const sentences: FactCheckedSentence[] = split.map((sentence) => {
    const gen = generatedMap.get(normalizeWhitespace(sentence));
    if (gen) {
      if (gen.factIds.length > 0) {
        const resolved: AllowedFact[] = [];
        const missing: string[] = [];
        for (const id of gen.factIds) {
          const found = factMap.get(id);
          if (found) {
            resolved.push(found);
          } else {
            missing.push(id);
          }
        }
        if (missing.length === 0) {
          return {
            text: sentence,
            status: "supported",
            factIds: resolved.map((f) => f.id),
            facts: resolved,
            offendingPhrases: [],
            reason: `Backed by ${resolved.map((f) => f.source).join(", ")}.`,
          };
        }
        return {
          text: sentence,
          status: "unsupported",
          factIds: [],
          facts: [],
          offendingPhrases: missing,
          reason: `Unknown source reference: ${missing.join(", ")}`,
        };
      }

      if (gen.neutral) {
        // Still guard against any accidental unbacked entity in a neutral slot
        const entityCheck = checkUserEditedSentence(
          sentence,
          allowedFacts,
          nameTokens,
          userNameTokens
        );
        if (entityCheck.status === "unsupported") {
          return entityCheck;
        }
        return {
          text: sentence,
          status: "neutral",
          factIds: [],
          facts: [],
          offendingPhrases: [],
          reason: "Greeting, ask, or closing.",
        };
      }
    }

    return checkUserEditedSentence(
      sentence,
      allowedFacts,
      nameTokens,
      userNameTokens
    );
  });

  const supportedCount = sentences.filter((s) => s.status === "supported").length;
  const neutralCount = sentences.filter((s) => s.status === "neutral").length;
  const unsupportedCount = sentences.filter(
    (s) => s.status === "unsupported"
  ).length;

  const pillLabel =
    unsupportedCount === 0
      ? "All sentences backed"
      : unsupportedCount === 1
        ? "1 needs a source"
        : `${unsupportedCount} need a source`;

  return {
    sentences,
    supportedCount,
    neutralCount,
    unsupportedCount,
    allBacked: unsupportedCount === 0,
    pillLabel,
  };
}
