import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { buildMatchPreview } from "@/lib/matches-preview";
import { matchesPreviewRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import { matchesPreviewSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await matchesPreviewRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      "Too many preview requests. Please wait a moment.",
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = matchesPreviewSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid preview payload."
    );
  }

  const store = getStore();
  const people = await store.listPeople();

  const result = buildMatchPreview(
    {
      facts: parsed.data.facts,
      targetSectors: parsed.data.targetSectors,
      preferredStage: parsed.data.preferredStage,
      workMode: parsed.data.workMode,
    },
    people,
    3
  );

  return Response.json(result);
}
