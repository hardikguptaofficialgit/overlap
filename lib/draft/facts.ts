import { resolveSenderName } from "@/lib/ai/provider";
import type { Company, Fact, FactKind, Person, Profile } from "@/lib/types";

export type AllowedFactSource =
  | "Your CV"
  | "Your answers"
  | "Company site / public info"
  | "Founder reply";

export type AllowedFactRole =
  | "user_name"
  | "user_headline"
  | "user_proof"
  | "user_sector"
  | "user_fact"
  | "person_name"
  | "person_role"
  | "person_location"
  | "person_education"
  | "person_experience"
  | "person_interest"
  | "company_name"
  | "company_oneliner"
  | "company_sector"
  | "company_city"
  | "company_stage"
  | "company_founded"
  | "founder_reply";

export interface AllowedFact {
  id: string;
  text: string;
  source: AllowedFactSource;
  role: AllowedFactRole;
  value: string;
  factKind?: FactKind;
}

export interface BuildAllowedFactsInput {
  profile: Profile | null;
  facts: Fact[];
  person: Person;
  company: Company;
  sessionUserName?: string | null;
}

function mapUserFactSource(source: string): AllowedFactSource {
  return source === "cv" ? "Your CV" : "Your answers";
}

function formatUserFactText(kind: FactKind, value: string): string {
  switch (kind) {
    case "education":
      return `Education: ${value}`;
    case "company":
      return `Experience at ${value}`;
    case "skill":
      return `Skill: ${value}`;
    case "location":
      return `Location: ${value}`;
    case "interest":
      return `Interest: ${value}`;
    default:
      return value;
  }
}

function normalizeFactKind(label: string): FactKind {
  const lower = label.toLowerCase().trim();
  if (
    lower === "education" ||
    lower === "company" ||
    lower === "skill" ||
    lower === "location" ||
    lower === "interest" ||
    lower === "other"
  ) {
    return lower;
  }
  return "other";
}

function slugId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/**
 * Builds the closed set of grounded facts allowed in drafts for a (user, person) pair.
 * Never includes raw CV text or private account fields outside structured facts.
 */
export function buildAllowedFacts({
  profile,
  facts,
  person,
  company,
  sessionUserName,
}: BuildAllowedFactsInput): AllowedFact[] {
  const allowed: AllowedFact[] = [];
  const seenIds = new Set<string>();
  const seenUserValues = new Set<string>();

  function pushFact(fact: AllowedFact) {
    let candidateId = fact.id;
    let counter = 2;
    while (seenIds.has(candidateId)) {
      candidateId = `${fact.id}-${counter}`;
      counter += 1;
    }
    seenIds.add(candidateId);
    allowed.push({ ...fact, id: candidateId });
  }

  // 1. User profile facts (strictly profile-scoped facts)
  const profileFacts = facts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );

  profileFacts.forEach((fact, idx) => {
    const value = fact.value.trim();
    if (!value) return;
    const factKind = normalizeFactKind(fact.label);
    seenUserValues.add(`${factKind}::${value.toLowerCase()}`);
    seenUserValues.add(value.toLowerCase());

    const rawId = slugId(fact.id) || String(idx + 1);
    pushFact({
      id: `user-fact-${rawId}`,
      text: formatUserFactText(factKind, value),
      source: mapUserFactSource(fact.source),
      role: "user_fact",
      value,
      factKind,
    });
  });

  // 2. Structured user profile fields not already captured as facts
  const senderName = resolveSenderName(profile?.name, sessionUserName);
  if (senderName) {
    pushFact({
      id: "user-name",
      text: `Sender name: ${senderName}`,
      source: "Your answers",
      role: "user_name",
      value: senderName,
    });
  }

  if (profile?.headline?.trim()) {
    const headline = profile.headline.trim();
    if (!seenUserValues.has(headline.toLowerCase())) {
      pushFact({
        id: "user-headline",
        text: `Headline: ${headline}`,
        source: "Your answers",
        role: "user_headline",
        value: headline,
      });
    }
  }

  if (profile?.proofOfWork?.trim()) {
    const proof = profile.proofOfWork.trim();
    pushFact({
      id: "user-proof",
      text: `Proof of work: ${proof}`,
      source: "Your answers",
      role: "user_proof",
      value: proof,
    });
  }

  const targetSectors = profile?.targetSectors ?? [];
  targetSectors.forEach((sector, idx) => {
    const trimmed = sector.trim();
    if (!trimmed || seenUserValues.has(trimmed.toLowerCase())) return;
    seenUserValues.add(trimmed.toLowerCase());
    pushFact({
      id: `user-sector-${idx + 1}`,
      text: `Target sector: ${trimmed}`,
      source: "Your answers",
      role: "user_sector",
      value: trimmed,
      factKind: "interest",
    });
  });

  const answers = profile?.answers;
  if (answers) {
    const extraLocations = [answers.hometown, answers.collegeCity]
      .map((item) => item?.trim())
      .filter((item): item is string => Boolean(item));
    extraLocations.forEach((loc, idx) => {
      if (seenUserValues.has(`location::${loc.toLowerCase()}`)) return;
      seenUserValues.add(`location::${loc.toLowerCase()}`);
      pushFact({
        id: `user-answer-loc-${idx + 1}`,
        text: `Location: ${loc}`,
        source: "Your answers",
        role: "user_fact",
        value: loc,
        factKind: "location",
      });
    });

    if (answers.activities?.trim()) {
      const act = answers.activities.trim();
      if (!seenUserValues.has(act.toLowerCase())) {
        pushFact({
          id: "user-answer-activities",
          text: `Activities: ${act}`,
          source: "Your answers",
          role: "user_fact",
          value: act,
          factKind: "other",
        });
      }
    }

    if (answers.interests?.trim()) {
      const intr = answers.interests.trim();
      if (!seenUserValues.has(intr.toLowerCase())) {
        pushFact({
          id: "user-answer-interests",
          text: `Interests: ${intr}`,
          source: "Your answers",
          role: "user_fact",
          value: intr,
          factKind: "interest",
        });
      }
    }
  }

  // 3. Founder & company public fields
  const publicSource: AllowedFactSource = "Company site / public info";

  pushFact({
    id: "person-name",
    text: `Founder: ${person.name}`,
    source: publicSource,
    role: "person_name",
    value: person.name,
  });

  pushFact({
    id: "person-role",
    text: `${person.name} is ${person.role} at ${company.name}`,
    source: publicSource,
    role: "person_role",
    value: person.role,
  });

  if (person.location?.trim()) {
    pushFact({
      id: "person-location",
      text: `${person.name} is based in ${person.location}`,
      source: publicSource,
      role: "person_location",
      value: person.location,
    });
  }

  pushFact({
    id: "company-name",
    text: `Company: ${company.name}`,
    source: publicSource,
    role: "company_name",
    value: company.name,
  });

  pushFact({
    id: "company-oneliner",
    text: `${company.name}: ${company.oneLiner}`,
    source: publicSource,
    role: "company_oneliner",
    value: company.oneLiner,
  });

  pushFact({
    id: "company-sector",
    text: `${company.name} sector: ${company.sector}`,
    source: publicSource,
    role: "company_sector",
    value: company.sector,
  });

  pushFact({
    id: "company-city",
    text: `${company.name} city: ${company.city}`,
    source: publicSource,
    role: "company_city",
    value: company.city,
  });

  pushFact({
    id: "company-stage",
    text: `${company.name} stage: ${company.stage}`,
    source: publicSource,
    role: "company_stage",
    value: company.stage,
  });

  if (company.foundedYear) {
    pushFact({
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
    pushFact({
      id: `person-edu-${idx + 1}`,
      text: `${person.name} education: ${details || edu.school}`,
      source: publicSource,
      role: "person_education",
      value: edu.school,
    });
  });

  person.experience.forEach((exp, idx) => {
    const yearsSuffix = exp.years ? ` (${exp.years})` : "";
    pushFact({
      id: `person-exp-${idx + 1}`,
      text: `${person.name} previously worked as ${exp.title} at ${exp.company}${yearsSuffix}`,
      source: publicSource,
      role: "person_experience",
      value: exp.company,
    });
  });

  person.interests.forEach((interest, idx) => {
    pushFact({
      id: `person-interest-${idx + 1}`,
      text: `${person.name} interest: ${interest}`,
      source: publicSource,
      role: "person_interest",
      value: interest,
    });
  });

  return allowed;
}
