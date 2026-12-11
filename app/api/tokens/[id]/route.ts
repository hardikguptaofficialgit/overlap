import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { sanitizeApiToken } from "@/lib/mcp/tokens";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid token id.");
  }

  const store = getStore();
  const existing = await store.getApiToken(user.id, validId.data);
  if (!existing) {
    return apiError(404, "NOT_FOUND", "Token not found.");
  }

  const nowIso = new Date().toISOString();
  const updated = existing.revokedAt
    ? existing
    : await store.saveApiToken(user.id, {
        ...existing,
        revokedAt: nowIso,
      });

  return Response.json({
    revoked: true,
    token: sanitizeApiToken(updated),
  });
}
