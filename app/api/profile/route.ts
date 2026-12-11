import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { FACT_KINDS, cleanFactValue } from "@/lib/extract";
import { buildMatchesForUser } from "@/lib/matches-service";
import { getStore } from "@/lib/store";
import type { Fact, FactKind, FactSource, Profile } from "@/lib/types";
import { profilePutSchema } from "@/lib/validation";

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

function normalizeFacts(
  userId: string,
  rawFacts: Array<{
    id?: string;
    kind?: string;
    label?: string;
    value: string;
    source?: string;
    createdAt?: string;
  }>
): Fact[] {
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const result: Fact[] = [];

  for (const item of rawFacts) {
    const kind = normalizeKind(item.kind ?? item.label);
    const value = cleanFactValue(item.value);
    if (value.length < 2) continue;

    const dedupeKey = `${kind}::${value.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    result.push({
      id: item.id?.trim() || randomUUID(),
      userId,
      personId: null,
      companyId: null,
      label: kind,
      value,
      source: normalizeSource(item.source),
      verified: true,
      createdAt: item.createdAt?.trim() || now,
    });
  }

  return result;
}

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const store = getStore();
  const [profile, allFacts] = await Promise.all([
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);
  const facts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );
  return Response.json({ profile, facts });
}

export async function PUT(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = profilePutSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid profile payload."
    );
  }

  const {
    name,
    email,
    headline: rawHeadline,
    proofOfWork,
    cvText,
    answers,
    preferences: incomingPreferences,
  } = parsed.data;
  const savedFacts = normalizeFacts(user.id, parsed.data.facts);
  const store = getStore();
  const existingProfile = await store.getProfile(user.id);
  const preferences = incomingPreferences ?? existingProfile?.preferences;
  const snippets = existingProfile?.snippets;

  const workModeCity =
    preferences?.workMode &&
    preferences.workMode.trim().toLowerCase() !== "remote"
      ? preferences.workMode.trim()
      : "";

  const skills = savedFacts
    .filter((f) => f.label === "skill")
    .map((f) => f.value);
  const targetCities = Array.from(
    new Set(
      [
        answers.hometown,
        answers.collegeCity,
        workModeCity,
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
  const headline = rawHeadline?.trim() ? rawHeadline.trim() : derivedHeadline;

  const profile: Profile = {
    id: user.id,
    userId: user.id,
    name,
    email,
    headline,
    summary: answers.activities,
    skills,
    targetSectors: answers.targetSectors,
    targetCities,
    proofOfWork,
    cvFileName: null,
    cvText,
    answers,
    ...(preferences ? { preferences } : {}),
    ...(snippets !== undefined ? { snippets } : {}),
    updatedAt: new Date().toISOString(),
  };

  const people = await store.listPeople();
  const computedMatches = buildMatchesForUser({
    userId: user.id,
    profile,
    profileFacts: savedFacts,
    people,
  });

  const saved = await store.saveProfileWithFactsAndMatches(user.id, {
    profile,
    facts: savedFacts,
    matches: computedMatches,
  });

  return Response.json({
    profile: saved.profile,
    facts: saved.facts,
    matchCount: saved.matches.length,
  });
}
