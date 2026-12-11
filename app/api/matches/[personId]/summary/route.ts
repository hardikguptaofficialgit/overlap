import { getWhyFounderSummaryForUser } from "@/lib/ai/why-founder-service";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { routeIdSchema } from "@/lib/validation";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ personId: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { personId } = await params;
  const validId = routeIdSchema.safeParse(personId);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid founder id.");
  }

  const result = await getWhyFounderSummaryForUser({
    userId: user.id,
    personId: validId.data,
    signal: request.signal,
  });

  if (!result.ok) {
    if (result.code === "RATE_LIMITED") {
      return result.rateLimitResponse;
    }
    return apiError(404, result.code, result.message);
  }

  return Response.json({
    personId: result.personId,
    summary: result.summary,
    engine: result.engine,
    cached: result.cached,
  });
}
