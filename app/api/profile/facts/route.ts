import { randomUUID } from "node:crypto";
import { FACT_KINDS, cleanFactValue } from "@/lib/extract";
import { getStore } from "@/lib/store";
import type { Fact, FactKind, FactSource } from "@/lib/types";

const VALID_KINDS = new Set<string>(FACT_KINDS);
const VALID_SOURCES = new Set<string>(["cv", "answer", "manual"]);

async function listProfileFacts() {
  const store = getStore();
  const all = await store.listFacts();
  return all.filter((fact) => fact.personId === null && fact.companyId === null);
}

async function syncProfileDerivedFields(profileFacts: Fact[]) {
  const store = getStore();
  const profile = await store.getProfile();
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

  await store.saveProfile({
    ...profile,
    skills,
    targetCities,
    updatedAt: new Date().toISOString(),
  });
}

export async function POST(request: Request) {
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
  const action =
    typeof body.action === "string" ? body.action.toLowerCase() : "add";
  const store = getStore();

  if (action === "add") {
    const rawKind = body.kind ?? body.label ?? "other";
    if (typeof rawKind !== "string" || !VALID_KINDS.has(rawKind)) {
      return Response.json(
        { error: "Invalid fact kind." },
        { status: 400 }
      );
    }
    const kind = rawKind as FactKind;
    const value =
      typeof body.value === "string" ? cleanFactValue(body.value) : "";
    if (value.length < 2) {
      return Response.json(
        { error: "Fact value must be at least 2 characters." },
        { status: 400 }
      );
    }

    const source: FactSource =
      typeof body.source === "string" && VALID_SOURCES.has(body.source)
        ? (body.source as FactSource)
        : "manual";

    const existing = await listProfileFacts();
    const duplicate = existing.find(
      (fact) =>
        fact.label === kind &&
        fact.value.toLowerCase() === value.toLowerCase()
    );
    if (duplicate) {
      return Response.json({ fact: duplicate, facts: existing });
    }

    const fact: Fact = {
      id: randomUUID(),
      personId: null,
      companyId: null,
      label: kind,
      value,
      source,
      verified: true,
      createdAt: new Date().toISOString(),
    };

    await store.saveFact(fact);
    const updatedFacts = await listProfileFacts();
    await syncProfileDerivedFields(updatedFacts);
    return Response.json({ fact, facts: updatedFacts }, { status: 201 });
  }

  if (action === "edit" || action === "update") {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return Response.json({ error: "Fact id is required." }, { status: 400 });
    }

    const existing = await listProfileFacts();
    const target = existing.find((fact) => fact.id === id);
    if (!target) {
      return Response.json({ error: "Fact not found." }, { status: 404 });
    }

    const rawKind = body.kind ?? body.label;
    let nextLabel = target.label;
    if (rawKind !== undefined) {
      if (typeof rawKind !== "string" || !VALID_KINDS.has(rawKind)) {
        return Response.json({ error: "Invalid fact kind." }, { status: 400 });
      }
      nextLabel = rawKind;
    }

    const value =
      typeof body.value === "string" ? cleanFactValue(body.value) : "";
    if (value.length < 2) {
      return Response.json(
        { error: "Fact value must be at least 2 characters." },
        { status: 400 }
      );
    }

    const updated: Fact = {
      ...target,
      label: nextLabel,
      value,
      verified: true,
    };

    await store.saveFact(updated);
    const updatedFacts = await listProfileFacts();
    await syncProfileDerivedFields(updatedFacts);
    return Response.json({ fact: updated, facts: updatedFacts });
  }

  if (action === "remove" || action === "delete") {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return Response.json({ error: "Fact id is required." }, { status: 400 });
    }

    const existing = await listProfileFacts();
    const target = existing.find((fact) => fact.id === id);
    if (!target) {
      return Response.json({ error: "Fact not found." }, { status: 404 });
    }

    await store.deleteFact(id);
    const updatedFacts = await listProfileFacts();
    await syncProfileDerivedFields(updatedFacts);
    return Response.json({ deletedId: id, facts: updatedFacts });
  }

  return Response.json(
    { error: `Unsupported action "${action}".` },
    { status: 400 }
  );
}
