import { requireApiUser } from "@/lib/auth/session";
import { loadUserBoardState } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const board = await loadUserBoardState(user.id, getStore());
  return Response.json(board);
}
