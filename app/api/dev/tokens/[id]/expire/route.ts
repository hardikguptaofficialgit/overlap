import { apiError } from "@/lib/api-error";
import { isDevLoginEnabled } from "@/lib/auth/capabilities";
import { requireApiUser } from "@/lib/auth/session";
import { expireApiTokenForDev, sanitizeApiToken } from "@/lib/mcp/tokens";
import { routeIdSchema } from "@/lib/validation";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (process.env.NODE_ENV === "production" || !isDevLoginEnabled()) {
    return apiError(404, "NOT_FOUND", "Not found.");
  }

  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid token id.");
  }

  const updated = await expireApiTokenForDev(user.id, validId.data);
  if (!updated) {
    return apiError(404, "NOT_FOUND", "Token not found.");
  }

  return Response.json({
    expired: true,
    token: sanitizeApiToken(updated),
  });
}
