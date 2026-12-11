import { requireApiUser } from "@/lib/auth/session";
import { listEnrichedPendingSends } from "@/lib/mcp/agent-requests";
import { getStore } from "@/lib/store";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const requests = await listEnrichedPendingSends(user.id, getStore());
  return Response.json({ requests });
}
