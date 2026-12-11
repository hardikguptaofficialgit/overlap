import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { runBatchDraft } from "@/lib/draft/batch";
import { getStore } from "@/lib/store";
import { batchDraftCreateSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = batchDraftCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid batch draft payload."
    );
  }

  const outcome = await runBatchDraft({
    userId: user.id,
    sessionUserName: user.name,
    personIds: parsed.data.personIds,
    tone: parsed.data.tone,
    store: getStore(),
  });

  if (outcome.rateLimitedResponse) {
    return outcome.rateLimitedResponse;
  }

  return Response.json(
    {
      results: outcome.results,
      draftIds: outcome.draftIds,
    },
    { status: outcome.draftIds.length > 0 ? 201 : 200 }
  );
}
