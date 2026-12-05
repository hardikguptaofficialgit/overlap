import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { computeEmailConfidence } from "@/lib/email/confidence";
import { getEmailCostSummary } from "@/lib/email/cost";
import { emailConfidenceRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import { emailConfidenceQuerySchema, routeIdSchema } from "@/lib/validation";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await emailConfidenceRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many email confidence checks. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid founder id.");
  }

  const url = new URL(request.url);
  const queryParsed = emailConfidenceQuerySchema.safeParse({
    recheck: url.searchParams.get("recheck") ?? undefined,
  });
  if (!queryParsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      queryParsed.error.issues[0]?.message ?? "Invalid query parameters."
    );
  }

  const store = getStore();
  const record = await store.getPerson(validId.data);
  if (!record) {
    return apiError(404, "NOT_FOUND", "Founder not found.");
  }

  const confidence = await computeEmailConfidence({
    person: record.person,
    company: record.company,
    forceRefresh: queryParsed.data.recheck,
  });

  return Response.json({
    ...confidence,
    costPer1k: getEmailCostSummary(),
  });
}
