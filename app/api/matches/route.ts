import { requireApiUser } from "@/lib/auth/session";
import { listEnrichedMatchesForUser } from "@/lib/matches-service";
import { getStore } from "@/lib/store";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const result = await listEnrichedMatchesForUser(user.id, getStore());
  return Response.json(result);
}
