import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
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

  const personRecord = await store.getPerson(draft.personId);
  return Response.json({
    draft,
    person: personRecord?.person ?? null,
    company: personRecord?.company ?? null,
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
    subject:
      parsed.data.subject !== undefined
        ? parsed.data.subject
        : existing.subject,
    body: parsed.data.body !== undefined ? parsed.data.body : existing.body,
    updatedAt: new Date().toISOString(),
  };

  await store.saveDraft(user.id, updated);
  return Response.json({ draft: updated });
}
