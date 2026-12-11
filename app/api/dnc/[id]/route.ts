import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const cleanId = id.trim();
  if (!cleanId) {
    return apiError(400, "INVALID_ID", "Invalid entry id.");
  }

  const deleted = await getStore().deleteDoNotContact(user.id, cleanId);
  if (!deleted) {
    return apiError(404, "NOT_FOUND", "Do-not-contact entry not found.");
  }

  return Response.json({ deleted: true, id: cleanId });
}
