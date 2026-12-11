import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { suggestSubjectsWithAi } from "@/lib/ai/subjects";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import { draftSubjectsSchema, routeIdSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const rateLimited = await checkAiRateLimit(user.id, "subject suggestions");
  if (rateLimited) return rateLimited;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid draft id.");
  }

  let rawBody: unknown = {};
  const contentLength = request.headers.get("content-length");
  if (contentLength !== "0") {
    try {
      const text = await request.text();
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return apiError(400, "INVALID_JSON", "Invalid JSON body.");
    }
  }

  const parsed = draftSubjectsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid subject request."
    );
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

  if (!personRecord) {
    return apiError(404, "NOT_FOUND", "Founder not found.");
  }

  const result = await suggestSubjectsWithAi({
    profile,
    facts: allFacts,
    person: personRecord.person,
    company: personRecord.company,
    currentSubject: parsed.data.subject ?? draft.subject,
    body: parsed.data.body ?? draft.body,
    signal: request.signal,
  });

  return Response.json({
    subjects: result.subjects,
    engine: result.engine,
  });
}
