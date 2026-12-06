import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { recomputeAndSaveMatchesForUser } from "@/lib/matches-service";
import { getStore } from "@/lib/store";
import type { Fact } from "@/lib/types";
import { parseFactActionPayload } from "@/lib/validation";

async function listProfileFacts(userId: string) {
  const store = getStore();
  const all = await store.listFacts(userId);
  return all.filter((fact) => fact.personId === null && fact.companyId === null);
}

async function syncProfileDerivedFields(userId: string, profileFacts: Fact[]) {
  const store = getStore();
  const profile = await store.getProfile(userId);
  if (!profile) return;

  const skills = profileFacts
    .filter((fact) => fact.label === "skill")
    .map((fact) => fact.value);
  const targetCities = Array.from(
    new Set(
      [
        profile.answers?.hometown ?? "",
        profile.answers?.collegeCity ?? "",
        ...profileFacts
          .filter((fact) => fact.label === "location")
          .map((fact) => fact.value),
      ]
        .map((c) => c.trim())
        .filter(Boolean)
    )
  );

  const updatedProfile = await store.saveProfile(userId, {
    ...profile,
    skills,
    targetCities,
    updatedAt: new Date().toISOString(),
  });
  await recomputeAndSaveMatchesForUser(userId, store, {
    profile: updatedProfile,
    profileFacts,
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = parseFactActionPayload(rawBody);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.message);
  }

  const store = getStore();
  const payload = parsed.data;

  if (payload.action === "add") {
    const kind = payload.kind ?? payload.label ?? "other";
    const existing = await listProfileFacts(user.id);
    const duplicate = existing.find(
      (fact) =>
        fact.label === kind &&
        fact.value.toLowerCase() === payload.value.toLowerCase()
    );
    if (duplicate) {
      return Response.json({ fact: duplicate, facts: existing });
    }

    const fact: Fact = {
      id: randomUUID(),
      userId: user.id,
      personId: null,
      companyId: null,
      label: kind,
      value: payload.value,
      source: payload.source,
      verified: true,
      createdAt: new Date().toISOString(),
    };

    await store.saveFact(user.id, fact);
    const updatedFacts = await listProfileFacts(user.id);
    await syncProfileDerivedFields(user.id, updatedFacts);
    return Response.json({ fact, facts: updatedFacts }, { status: 201 });
  }

  if (payload.action === "edit") {
    const existing = await listProfileFacts(user.id);
    const target = existing.find((fact) => fact.id === payload.id);
    if (!target) {
      return apiError(404, "NOT_FOUND", "Fact not found.");
    }

    const updated: Fact = {
      ...target,
      label: payload.kind ?? payload.label ?? target.label,
      value: payload.value,
      verified: true,
    };

    await store.saveFact(user.id, updated);
    const updatedFacts = await listProfileFacts(user.id);
    await syncProfileDerivedFields(user.id, updatedFacts);
    return Response.json({ fact: updated, facts: updatedFacts });
  }

  const existing = await listProfileFacts(user.id);
  const target = existing.find((fact) => fact.id === payload.id);
  if (!target) {
    return apiError(404, "NOT_FOUND", "Fact not found.");
  }

  await store.deleteFact(user.id, payload.id);
  const updatedFacts = await listProfileFacts(user.id);
  await syncProfileDerivedFields(user.id, updatedFacts);
  return Response.json({ deletedId: payload.id, facts: updatedFacts });
}
