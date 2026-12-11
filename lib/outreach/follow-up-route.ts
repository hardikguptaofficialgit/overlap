import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { apiError } from "@/lib/api-error";
import {
  createFollowUpDraft,
  FollowUpError,
  loadUserBoardState,
} from "@/lib/outreach/board";
import { draftRegenerateRateLimiter } from "@/lib/rate-limit";
import type { OverlapStore } from "@/lib/store";
import { followUpCreateSchema, routeIdSchema } from "@/lib/validation";

export interface FollowUpPostUser {
  id: string;
  name?: string | null;
}

/**
 * Authenticated HTTP handler for `POST /api/track/[id]/follow-up`.
 */
export async function handleFollowUpPost({
  request,
  draftId,
  user,
  store,
}: {
  request: Request;
  draftId: string;
  user: FollowUpPostUser;
  store: OverlapStore;
}): Promise<Response> {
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

  const validId = routeIdSchema.safeParse(draftId);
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
