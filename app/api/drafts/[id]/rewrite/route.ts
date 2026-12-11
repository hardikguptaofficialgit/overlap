import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { rewriteSentenceWithAi } from "@/lib/ai/rewrite";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { getStore } from "@/lib/store";
import { draftRewriteSchema, routeIdSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const rateLimited = await checkAiRateLimit(user.id, "sentence rewrites");
  if (rateLimited) return rateLimited;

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

  const parsed = draftRewriteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid rewrite payload."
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

  const allowedFacts = buildAllowedFacts({
    profile,
    facts: allFacts,
    person: personRecord.person,
    company: personRecord.company,
    sessionUserName: user.name,
  });

  const result = await rewriteSentenceWithAi({
    sentence: parsed.data.sentence,
    mode: parsed.data.mode,
    allowedFacts,
    signal: request.signal,
  });

  return Response.json(result);
}
