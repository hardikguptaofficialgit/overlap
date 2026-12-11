import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { diffWords } from "@/lib/draft/diff";
import { factCheckDraft } from "@/lib/draft/factcheck";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { getStore } from "@/lib/store";
import type { Draft } from "@/lib/types";
import { draftUpdateSchema, routeIdSchema } from "@/lib/validation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid draft id.");
  }

  const store = getStore();
  const draft = await store.getDraft(user.id, validId.data);
  if (!draft) {
    return apiError(404, "NOT_FOUND", "Draft not found.");
  }

  const [personRecord, profile, allFacts] = await Promise.all([
    store.getPerson(draft.personId),
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);

  const allowedFacts = personRecord
    ? buildAllowedFacts({
        profile,
        facts: allFacts,
        person: personRecord.person,
        company: personRecord.company,
        sessionUserName: user.name,
      })
    : [];

  const factCheck = factCheckDraft({
    body: draft.body,
    allowedFacts,
    generatedSentences: draft.generatedSentences,
  });

  const diff = diffWords(draft.generatedBody ?? draft.body, draft.body);

  return Response.json({
    draft,
    person: personRecord?.person ?? null,
    company: personRecord?.company ?? null,
    allowedFacts,
    factCheck,
    diff,
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid draft id.");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = draftUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid draft update payload."
    );
  }

  const store = getStore();
  const existing = await store.getDraft(user.id, validId.data);
  if (!existing) {
    return apiError(404, "NOT_FOUND", "Draft not found.");
  }

  const updated: Draft = {
    ...existing,
    toEmail:
      parsed.data.toEmail !== undefined
        ? parsed.data.toEmail
        : existing.toEmail,
    subject:
      parsed.data.subject !== undefined
        ? parsed.data.subject
        : existing.subject,
    body: parsed.data.body !== undefined ? parsed.data.body : existing.body,
    tone: parsed.data.tone !== undefined ? parsed.data.tone : existing.tone,
    updatedAt: new Date().toISOString(),
  };

  await store.saveDraft(user.id, updated);

  const [personRecord, profile, allFacts] = await Promise.all([
    store.getPerson(updated.personId),
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);

  const allowedFacts = personRecord
    ? buildAllowedFacts({
        profile,
        facts: allFacts,
        person: personRecord.person,
        company: personRecord.company,
        sessionUserName: user.name,
      })
    : [];

  const factCheck = factCheckDraft({
    body: updated.body,
    allowedFacts,
    generatedSentences: updated.generatedSentences,
  });

  const diff = diffWords(updated.generatedBody ?? updated.body, updated.body);

  return Response.json({ draft: updated, factCheck, diff });
}
