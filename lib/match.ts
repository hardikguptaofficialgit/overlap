import {
  canonicalizeCity,
  canonicalizeEducation,
  cleanFactValue,
  getSkillPatterns,
} from "./extract";
import type {
  Company,
  FactKind,
  MatchReason,
  MatchReasonKind,
  Person,
} from "./types";

/**
 * Documented scoring weights for explainable founder overlap matching.
 * Total score is clamped to 0..100.
 */
export const MATCH_WEIGHTS = {
  /** Shared college or university (strongest warm-intro anchor). */
  education: 30,
  /** Shared past or current employer. */
  company: 25,
  /** Grounded skill/stack overlap with founder background or company focus (first match 15, max 20). */
  skill: 15,
  skillSecondaryBonus: 5,
  skillCap: 20,
  /** Same city across user location facts and founder/company city. */
  location: 15,
  /** Shared interest or outside-class activity (first match 12, max 18). */
  interest: 12,
  interestSecondaryBonus: 6,
  interestCap: 18,
  /** User target sector matches company sector. */
  sector: 10,
} as const;

export interface MatchUserFactInput {
  kind?: FactKind | string;
  label?: string;
  value: string;
  source?: string;
}

export interface MatchInput {
  facts: MatchUserFactInput[];
  targetSectors?: string[];
}

export interface PersonWithCompanyInput {
  person: Person;
  company: Company;
}

export interface PersonMatchResult {
  score: number;
  reasons: MatchReason[];
  chips: MatchReason[];
}

export interface RankedPersonMatch extends PersonMatchResult {
  person: Person;
  company: Company;
}

const SECTOR_SPECIFIC_SKILLS: Record<string, Set<string>> = {
  ai: new Set([
    "machine learning",
    "deep learning",
    "pytorch",
    "tensorflow",
    "scikit-learn",
    "llms",
    "rag",
    "nlp",
    "computer vision",
    "langchain",
    "hugging face",
    "openai api",
    "vector databases",
    "fine-tuning",
  ]),
  "dev tools": new Set([
    "graphql",
    "rest apis",
    "grpc",
    "playwright",
    "cypress",
    "jest",
    "vitest",
    "git",
    "github actions",
    "ci/cd",
    "clickhouse",
    "trpc",
  ]),
  infra: new Set([
    "docker",
    "kubernetes",
    "terraform",
    "linux",
    "aws",
    "gcp",
    "azure",
    "kafka",
    "prometheus",
    "grafana",
    "datadog",
    "serverless",
    "nginx",
    "cloudflare",
    "clickhouse",
    "redis",
  ]),
};

const INTEREST_STOPWORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "from",
  "into",
  "over",
  "india",
  "indian",
  "startup",
  "startups",
  "tech",
  "technology",
  "building",
  "built",
  "work",
  "working",
  "tools",
  "tool",
  "platform",
  "systems",
  "system",
  "product",
  "products",
  "software",
  "engineering",
  "data",
  "club",
  "college",
]);

function normalizeFactKind(fact: MatchUserFactInput): FactKind {
  const raw = (fact.kind ?? fact.label ?? "other").toLowerCase().trim();
  if (
    raw === "education" ||
    raw === "company" ||
    raw === "skill" ||
    raw === "interest" ||
    raw === "location" ||
    raw === "other"
  ) {
    return raw;
  }
  return "other";
}

function userSourcePrefix(source?: string): string {
  if (source === "cv") return "Your CV";
  if (source === "answer") return "Your answers";
  return "Your profile";
}

function formatReasonSource(
  userSource: string | undefined,
  userFact: string,
  company: Company,
  person: Person
): string {
  const publicSource = person.publicLinks[0] || company.source || company.website;
  return `${userSourcePrefix(userSource)}: ${userFact} · Public info: company site (${publicSource})`;
}

function normalizeCompanyName(raw: string): string {
  const cleaned = cleanFactValue(raw)
    .toLowerCase()
    .replace(/[.,()'"’&-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const stripped = cleaned
    .replace(
      /\b(?:pvt|private|ltd|limited|inc|llc|corp|corporation|technologies|technology|tech|labs|india)\b/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length >= 3 ? stripped : cleaned;
}

function normalizeSectorName(raw: string): string {
  const cleaned = cleanFactValue(raw).toLowerCase();
  if (cleaned === "developer tools" || cleaned === "devtools") {
    return "dev tools";
  }
  if (cleaned === "edtech" || cleaned === "edtech and hiring") {
    return "edtech & hiring";
  }
  if (cleaned === "infrastructure") {
    return "infra";
  }
  return cleaned;
}

function normalizePhrase(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[-_]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\bdev\s+tools\b/g, "developer tools")
    .replace(/\bopen\s+source\b/g, "opensource")
    .replace(/\s+/g, " ")
    .trim();
}

function extractMeaningfulTokens(raw: string): string[] {
  return normalizePhrase(raw)
    .split(" ")
    .filter((token) => token.length >= 3 && !INTEREST_STOPWORDS.has(token));
}

function interestsOverlap(userText: string, targetText: string): boolean {
  const normUser = normalizePhrase(userText);
  const normTarget = normalizePhrase(targetText);
  if (!normUser || !normTarget || normUser.length < 3) return false;

  if (normUser === normTarget) return true;

  // Multi-word exact phrase inclusion (e.g. "opensource" in "opensource software")
  if (
    (normUser.includes(" ") || normUser === "opensource") &&
    normTarget.includes(normUser)
  ) {
    return true;
  }
  if (
    (normTarget.includes(" ") || normTarget === "opensource") &&
    normUser.includes(normTarget)
  ) {
    return true;
  }

  const userTokens = extractMeaningfulTokens(userText);
  const targetTokens = new Set(extractMeaningfulTokens(targetText));
  if (userTokens.length === 0 || targetTokens.size === 0) return false;

  const shared = userTokens.filter((token) => targetTokens.has(token));
  if (shared.length >= 2) return true;
  if (shared.length === 1 && userTokens.length === 1) return true;
  return false;
}

function reasonPrioritySort(a: MatchReason, b: MatchReason): number {
  if (b.weight !== a.weight) return b.weight - a.weight;
  const kindOrder: Record<MatchReasonKind, number> = {
    education: 0,
    company: 1,
    location: 2,
    skill: 3,
    interest: 4,
    sector: 5,
  };
  if (kindOrder[a.kind] !== kindOrder[b.kind]) {
    return kindOrder[a.kind] - kindOrder[b.kind];
  }
  return a.label.localeCompare(b.label, "en");
}

/**
 * Pure, explainable matcher comparing a candidate's facts & target sectors
 * against one founder + company. Never fabricates overlap reasons.
 */
export function matchPerson(
  input: MatchInput,
  target: PersonWithCompanyInput
): PersonMatchResult {
  const { person, company } = target;
  const normalizedFacts = (input.facts ?? [])
    .map((fact) => ({
      kind: normalizeFactKind(fact),
      value: cleanFactValue(fact.value),
      source: fact.source,
    }))
    .filter((fact) => fact.value.length >= 2);

  const reasons: MatchReason[] = [];
  const seenReasonKeys = new Set<string>();

  function pushReason(reason: MatchReason) {
    const key = `${reason.kind}::${reason.personFact.toLowerCase()}::${reason.userFact.toLowerCase()}`;
    if (seenReasonKeys.has(key)) return;
    seenReasonKeys.add(key);
    reasons.push(reason);
  }

  // 1. Same college/school (alias-aware)
  const eduFacts = normalizedFacts.filter((f) => f.kind === "education");
  const matchedSchools = new Set<string>();
  for (const fact of eduFacts) {
    const userSchoolKey = canonicalizeEducation(fact.value);
    if (!userSchoolKey) continue;
    for (const edu of person.education) {
      const personSchoolKey = canonicalizeEducation(edu.school);
      if (!personSchoolKey || matchedSchools.has(personSchoolKey)) continue;
      if (userSchoolKey === personSchoolKey) {
        matchedSchools.add(personSchoolKey);
        pushReason({
          kind: "education",
          userFact: fact.value,
          personFact: edu.school,
          label: `Same college: ${edu.school}`,
          weight: MATCH_WEIGHTS.education,
          source: formatReasonSource(fact.source, fact.value, company, person),
        });
      }
    }
  }

  // 2. Same past or current company
  const companyFacts = normalizedFacts.filter((f) => f.kind === "company");
  const personCompanies: Array<{ name: string; context: string }> = [
    ...person.experience.map((exp) => ({
      name: exp.company,
      context: `Past company: ${exp.company}`,
    })),
    {
      name: company.name,
      context: `Same company: ${company.name}`,
    },
  ];
  const matchedCompanies = new Set<string>();
  for (const fact of companyFacts) {
    const userCoKey = normalizeCompanyName(fact.value);
    if (!userCoKey) continue;
    for (const entry of personCompanies) {
      const targetCoKey = normalizeCompanyName(entry.name);
      if (!targetCoKey || matchedCompanies.has(targetCoKey)) continue;
      if (userCoKey === targetCoKey) {
        matchedCompanies.add(targetCoKey);
        pushReason({
          kind: "company",
          userFact: fact.value,
          personFact: entry.name,
          label: entry.context,
          weight: MATCH_WEIGHTS.company,
          source: formatReasonSource(fact.source, fact.value, company, person),
        });
      }
    }
  }

  // 3. Same city (user location facts vs founder/company city, alias-aware)
  const locationFacts = normalizedFacts.filter((f) => f.kind === "location");
  const personCityKey = canonicalizeCity(person.location);
  const companyCityKey = canonicalizeCity(company.city);
  let matchedCity = false;
  for (const fact of locationFacts) {
    if (matchedCity) break;
    const userCityKey = canonicalizeCity(fact.value);
    if (!userCityKey) continue;
    if (userCityKey === personCityKey) {
      matchedCity = true;
      pushReason({
        kind: "location",
        userFact: fact.value,
        personFact: person.location,
        label: `Same city: ${person.location}`,
        weight: MATCH_WEIGHTS.location,
        source: formatReasonSource(fact.source, fact.value, company, person),
      });
    } else if (userCityKey === companyCityKey) {
      matchedCity = true;
      pushReason({
        kind: "location",
        userFact: fact.value,
        personFact: company.city,
        label: `Same city: ${company.city}`,
        weight: MATCH_WEIGHTS.location,
        source: formatReasonSource(fact.source, fact.value, company, person),
      });
    }
  }

  // 4. Shared skill/stack vs founder background or company sector/focus
  const skillFacts = normalizedFacts.filter((f) => f.kind === "skill");
  const founderSkillContexts: Array<{ text: string; targetLabel: string }> = [
    ...person.experience.map((exp) => ({
      text: `${exp.title} at ${exp.company}`,
      targetLabel: `${exp.title} @ ${exp.company}`,
    })),
    { text: person.role, targetLabel: person.role },
    ...person.interests.map((interest) => ({
      text: interest,
      targetLabel: interest,
    })),
    {
      text: `${company.oneLiner} ${company.whyWanted}`,
      targetLabel: `${company.name} (${company.sector})`,
    },
  ];

  const normalizedCompanySector = normalizeSectorName(company.sector);
  const sectorSkillSet = SECTOR_SPECIFIC_SKILLS[normalizedCompanySector];
  let skillScoreTotal = 0;
  const matchedSkillNames = new Set<string>();

  for (const fact of skillFacts) {
    if (skillScoreTotal >= MATCH_WEIGHTS.skillCap) break;
    const skillLower = fact.value.toLowerCase();
    if (matchedSkillNames.has(skillLower)) continue;

    const patterns = getSkillPatterns(fact.value);
    let matchedTarget: string | null = null;

    for (const ctx of founderSkillContexts) {
      if (patterns.some((pattern) => pattern.test(ctx.text))) {
        matchedTarget = ctx.targetLabel;
        break;
      }
    }

    if (!matchedTarget && sectorSkillSet?.has(skillLower)) {
      matchedTarget = `${company.sector} sector`;
    }

    if (matchedTarget) {
      matchedSkillNames.add(skillLower);
      const increment =
        skillScoreTotal === 0
          ? MATCH_WEIGHTS.skill
          : Math.min(
              MATCH_WEIGHTS.skillSecondaryBonus,
              MATCH_WEIGHTS.skillCap - skillScoreTotal
            );
      if (increment <= 0) break;
      skillScoreTotal += increment;
      pushReason({
        kind: "skill",
        userFact: fact.value,
        personFact: matchedTarget,
        label: `Skill fit: ${fact.value}`,
        weight: increment,
        source: formatReasonSource(fact.source, fact.value, company, person),
      });
    }
  }

  // 5. User target sectors vs company sector (reason kind "sector")
  const targetSectors = Array.from(
    new Set(
      (input.targetSectors ?? [])
        .map((s) => cleanFactValue(s))
        .filter((s) => s.length > 0)
    )
  );
  const normalizedTargetSectors = new Set(
    targetSectors.map((s) => normalizeSectorName(s))
  );
  let matchedSector = false;
  for (const userSector of targetSectors) {
    if (matchedSector) break;
    if (normalizeSectorName(userSector) === normalizedCompanySector) {
      matchedSector = true;
      pushReason({
        kind: "sector",
        userFact: userSector,
        personFact: company.sector,
        label: `Target sector: ${company.sector}`,
        weight: MATCH_WEIGHTS.sector,
        source: formatReasonSource("answer", userSector, company, person),
      });
    }
  }

  // 6. Shared interest vs founder interests / company oneLiner / sector
  const interestFacts = normalizedFacts.filter(
    (f) => f.kind === "interest" || f.kind === "other"
  );
  const interestTargets: Array<{ text: string; label: string }> = [
    ...person.interests.map((item) => ({ text: item, label: item })),
    { text: company.oneLiner, label: `${company.name} focus` },
    { text: company.sector, label: `${company.sector} sector` },
  ];

  let interestScoreTotal = 0;
  const matchedInterestValues = new Set<string>();
  for (const fact of interestFacts) {
    if (interestScoreTotal >= MATCH_WEIGHTS.interestCap) break;
    const factNorm = normalizePhrase(fact.value);
    if (!factNorm || matchedInterestValues.has(factNorm)) continue;

    // Avoid double-counting targetSectors already matched as kind "sector"
    if (
      matchedSector &&
      normalizedTargetSectors.has(normalizeSectorName(fact.value))
    ) {
      continue;
    }

    const hit = interestTargets.find((targetItem) =>
      interestsOverlap(fact.value, targetItem.text)
    );
    if (hit) {
      matchedInterestValues.add(factNorm);
      const increment =
        interestScoreTotal === 0
          ? MATCH_WEIGHTS.interest
          : Math.min(
              MATCH_WEIGHTS.interestSecondaryBonus,
              MATCH_WEIGHTS.interestCap - interestScoreTotal
            );
      if (increment <= 0) break;
      interestScoreTotal += increment;
      pushReason({
        kind: "interest",
        userFact: fact.value,
        personFact: hit.label,
        label: `Shared interest: ${hit.label === `${company.name} focus` ? fact.value : hit.label}`,
        weight: increment,
        source: formatReasonSource(fact.source, fact.value, company, person),
      });
    }
  }

  const sortedReasons = [...reasons].sort(reasonPrioritySort);
  const rawScore = sortedReasons.reduce((sum, reason) => sum + reason.weight, 0);
  const score = Math.min(100, Math.max(0, Math.round(rawScore)));

  return {
    score,
    reasons: sortedReasons,
    chips: sortedReasons.slice(0, 3),
  };
}

/**
 * Scores and ranks founders descending with a deterministic, stable tie-break.
 */
export function rankMatches(
  input: MatchInput,
  people: PersonWithCompanyInput[]
): RankedPersonMatch[] {
  const scored: RankedPersonMatch[] = people.map((entry) => {
    const result = matchPerson(input, entry);
    return {
      person: entry.person,
      company: entry.company,
      ...result,
    };
  });

  return scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.reasons.length !== a.reasons.length) {
      return b.reasons.length - a.reasons.length;
    }
    const nameCmp = a.person.name.localeCompare(b.person.name, "en");
    if (nameCmp !== 0) return nameCmp;
    return a.person.id.localeCompare(b.person.id, "en");
  });
}
