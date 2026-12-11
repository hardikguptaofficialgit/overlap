import { requireApiUser } from "@/lib/auth/session";
import { handleFollowUpPost } from "@/lib/outreach/follow-up-route";
import { getStore } from "@/lib/store";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  return handleFollowUpPost({
    request,
    draftId: id,
    user,
    store: getStore(),
  });
}
