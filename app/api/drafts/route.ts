import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { factCheckDraft } from "@/lib/draft/factcheck";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { generateDraftWithOptionalLlm } from "@/lib/draft/llm";
import { filterActiveDrafts } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";
import type { Draft } from "@/lib/types";
import { draftCreateSchema } from "@/lib/validation";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const store = getStore();
  const [drafts, people, profile, allFacts] = await Promise.all([
    store.listDrafts(user.id),
    store.listPeople(),
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const sorted = filterActiveDrafts(drafts, peopleMap).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );

  const enriched = sorted.map((draft) => {
    const personRecord = peopleMap.get(draft.personId);
    const factCheck = personRecord
      ? factCheckDraft({
          body: draft.body,
          allowedFacts: buildAllowedFacts({
            profile,
            facts: allFacts,
            person: personRecord.person,
            company: personRecord.company,
            sessionUserName: user.name,
          }),
          generatedSentences: draft.generatedSentences,
        })
      : null;

    return {
      ...draft,
      person: personRecord?.person ?? null,
      company: personRecord?.company ?? null,
      factCheck: factCheck
        ? {
            allBacked: factCheck.allBacked,
            unsupportedCount: factCheck.unsupportedCount,
            pillLabel: factCheck.pillLabel,
          }
        : null,
    };
  });

  return Response.json({ drafts: enriched });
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

  const parsed = draftCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid draft payload."
    );
  }

  const store = getStore();
  const personRecord = await store.getPerson(parsed.data.personId);
  if (!personRecord) {
    return apiError(404, "NOT_FOUND", "Founder not found.");
  }

  const now = new Date().toISOString();
  const shouldGenerate =
    parsed.data.generate === true ||
    (parsed.data.tone !== undefined &&
      !parsed.data.subject &&
      !parsed.data.body);

  let draft: Draft;

  if (shouldGenerate) {
    const [profile, allFacts] = await Promise.all([
      store.getProfile(user.id),
      store.listFacts(user.id),
    ]);
    const tone =
      parsed.data.tone ?? profile?.preferences?.preferredTone ?? "short";
    const generated = await generateDraftWithOptionalLlm({
      profile,
      sessionUserName: user.name,
      facts: allFacts,
      person: personRecord.person,
      company: personRecord.company,
      tone,
      seed: 0,
    });
    draft = {
      id: randomUUID(),
      userId: user.id,
      personId: personRecord.person.id,
      companyId: personRecord.company.id,
      toEmail: parsed.data.toEmail ?? personRecord.person.email ?? null,
      subject: generated.subject,
      body: generated.body,
      status: "draft",
      tone,
      engine: generated.engine,
      seed: 0,
      generatedSubject: generated.subject,
      generatedBody: generated.body,
      generatedSentences: generated.sentences,
      createdAt: now,
      updatedAt: now,
    };
  } else {
    draft = {
      id: randomUUID(),
      userId: user.id,
      personId: personRecord.person.id,
      companyId: personRecord.company.id,
      toEmail: parsed.data.toEmail ?? personRecord.person.email ?? null,
      subject: parsed.data.subject,
      body: parsed.data.body,
      status: "draft",
      tone: parsed.data.tone,
      createdAt: now,
      updatedAt: now,
    };
  }

  await store.saveDraft(user.id, draft);
  return Response.json({ draft }, { status: 201 });
}
