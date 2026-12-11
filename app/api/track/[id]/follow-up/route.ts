import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  createFollowUpDraft,
  FollowUpError,
  loadUserBoardState,
} from "@/lib/outreach/board";
import { draftRegenerateRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import { followUpCreateSchema, routeIdSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await draftRegenerateRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many follow-up draft requests. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const aiRateLimited = await checkAiRateLimit(
    user.id,
    "follow-up draft requests"
  );
  if (aiRateLimited) return aiRateLimited;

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

  const parsed = followUpCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid follow-up payload."
    );
  }

  const store = getStore();
  let created: Awaited<ReturnType<typeof createFollowUpDraft>>;
  try {
    created = await createFollowUpDraft({
      store,
      userId: user.id,
      draftId: validId.data,
      day: parsed.data.day,
      sessionUserName: user.name,
      signal: request.signal,
    });
  } catch (err) {
    if (err instanceof FollowUpError) {
      return apiError(err.status, err.code, err.message);
    }
    throw err;
  }

  if (!created) {
    return apiError(404, "NOT_FOUND", "Draft not found.");
  }

  const board = await loadUserBoardState(user.id, store);

  return Response.json(
    {
      followUpDraft: created.followUpDraft,
      event: created.event,
      factCheck: created.factCheck,
      board,
      day: created.day,
      engine: created.followUpDraft.engine ?? "rules",
    },
    { status: 201 }
  );
}
