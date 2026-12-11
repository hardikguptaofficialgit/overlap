import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid request id.");
  }

  const store = getStore();
  const pending = await store.getPendingSend(user.id, validId.data);
  if (!pending) {
    return apiError(404, "NOT_FOUND", "Agent send request not found.");
  }

  if (pending.status !== "pending") {
    return apiError(
      409,
      "ALREADY_RESOLVED",
      `Request is already ${pending.status}.`
    );
  }

  const updated = await store.savePendingSend(user.id, {
    ...pending,
    status: "rejected",
    resolvedAt: new Date().toISOString(),
  });

  return Response.json({ request: updated });
}
