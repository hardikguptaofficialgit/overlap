import { randomUUID } from "node:crypto";
import { FACT_KINDS, cleanFactValue } from "@/lib/extract";
import { getStore } from "@/lib/store";
import type { Fact, FactKind, FactSource, Profile, ProfileAnswers } from "@/lib/types";

const DEMO_PROFILE_ID = "demo-profile";
const VALID_KINDS = new Set<string>(FACT_KINDS);
const VALID_SOURCES = new Set<string>(["cv", "answer", "manual"]);

function normalizeKind(value: unknown): FactKind {
  if (typeof value === "string" && VALID_KINDS.has(value)) {
    return value as FactKind;
  }
  return "other";
}

function normalizeSource(value: unknown): FactSource {
  if (typeof value === "string" && VALID_SOURCES.has(value)) {
    return value as FactSource;
  }
  return "manual";
}

function normalizeAnswers(raw: unknown): ProfileAnswers {
  const obj =
    typeof raw === "object" && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  const str = (val: unknown, max = 500) =>
    typeof val === "string" ? val.trim().slice(0, max) : "";
  const sectors = Array.isArray(obj.targetSectors)
    ? Array.from(
        new Set(
          obj.targetSectors
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter(Boolean)
        )
      )
    : [];

  return {
    hometown: str(obj.hometown, 120),
    collegeCity: str(obj.collegeCity, 120),
    activities: str(obj.activities, 1000),
    interests: str(obj.interests, 1000),
    targetSectors: sectors,
  };
}

function normalizeFacts(rawFacts: unknown): Fact[] {
  if (!Array.isArray(rawFacts)) return [];
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const result: Fact[] = [];

  for (const item of rawFacts) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    const kind = normalizeKind(obj.kind ?? obj.label);
    const value =
      typeof obj.value === "string" ? cleanFactValue(obj.value) : "";
    if (value.length < 2) continue;

    const dedupeKey = `${kind}::${value.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const source = normalizeSource(obj.source);
    const id =
      typeof obj.id === "string" && obj.id.trim()
        ? obj.id.trim()
        : randomUUID();
    const createdAt =
      typeof obj.createdAt === "string" && obj.createdAt.trim()
        ? obj.createdAt
        : now;

    result.push({
      id,
      personId: null,
      companyId: null,
      label: kind,
      value,
      source,
      verified: true,
      createdAt,
    });
  }

  return result;
}

export async function GET() {
  const store = getStore();
  const [profile, allFacts] = await Promise.all([
    store.getProfile(),
    store.listFacts(),
  ]);
  const facts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );
  return Response.json({ profile, facts });
}

export async function PUT(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (typeof rawBody !== "object" || rawBody === null) {
    return Response.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  const body = rawBody as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (!name) {
    return Response.json({ error: "Name is required." }, { status: 400 });
  }

  const rawEmail = typeof body.email === "string" ? body.email.trim().slice(0, 200) : "";
  const email = rawEmail.length > 0 ? rawEmail : null;
  const cvText =
    typeof body.cvText === "string" ? body.cvText.slice(0, 200_000) : "";
  const answers = normalizeAnswers(body.answers);
  const savedFacts = normalizeFacts(body.facts);

  const skills = savedFacts
    .filter((f) => f.label === "skill")
    .map((f) => f.value);
  const targetCities = Array.from(
    new Set(
      [
        answers.hometown,
        answers.collegeCity,
        ...savedFacts
          .filter((f) => f.label === "location")
          .map((f) => f.value),
      ]
        .map((c) => c.trim())
        .filter(Boolean)
    )
  );

  const firstEdu = savedFacts.find((f) => f.label === "education")?.value;
  const firstCompany = savedFacts.find((f) => f.label === "company")?.value;
  const derivedHeadline = [firstEdu, firstCompany].filter(Boolean).join(" · ");
  const headline =
    typeof body.headline === "string" && body.headline.trim()
      ? body.headline.trim().slice(0, 200)
      : derivedHeadline;

  const profile: Profile = {
    id: DEMO_PROFILE_ID,
    name,
    email,
    headline,
    summary: answers.activities,
    skills,
    targetSectors: answers.targetSectors,
    targetCities,
    proofOfWork:
      typeof body.proofOfWork === "string"
        ? body.proofOfWork.trim().slice(0, 1000)
        : "",
    cvFileName: null,
    cvText,
    answers,
    updatedAt: new Date().toISOString(),
  };

  const store = getStore();
  await Promise.all([
    store.saveProfile(profile),
    store.replaceProfileFacts(savedFacts),
  ]);

  return Response.json({ profile, facts: savedFacts });
}
