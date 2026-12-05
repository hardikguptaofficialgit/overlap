import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  listEnrichedMatchesForUser,
  recomputeAndSaveMatchesForUser,
} from "@/lib/matches-service";
import { matchesRefreshRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import { matchesRefreshSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await matchesRefreshRateLimiter.check(
    `${user.id}:matches-refresh`
  );
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      "Too many match refresh requests. Please wait a moment and try again.",
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  let rawBody: unknown = undefined;
  const textBody = await request.text();
  if (textBody.trim().length > 0) {
    try {
      rawBody = JSON.parse(textBody);
    } catch {
      return apiError(400, "INVALID_JSON", "Invalid JSON body.");
    }
  }

  const parsed = matchesRefreshSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid match refresh payload."
    );
  }

  const store = getStore();
  await recomputeAndSaveMatchesForUser(user.id, store);
  const result = await listEnrichedMatchesForUser(user.id, store);
  return Response.json(result);
}
