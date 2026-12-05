import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { buildBoardState, createFollowUpDraft } from "@/lib/outreach/board";
import { draftRegenerateRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await draftRegenerateRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many follow-up draft requests. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid draft id.");
  }

  const store = getStore();
  const created = await createFollowUpDraft({
    store,
    userId: user.id,
    draftId: validId.data,
  });

  if (!created) {
    return apiError(404, "NOT_FOUND", "Draft not found.");
  }

  const [drafts, events, people] = await Promise.all([
    store.listDrafts(user.id),
    store.listOutreachEvents(user.id),
    store.listPeople(),
  ]);
  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const board = buildBoardState({ drafts, events, peopleMap });

  return Response.json(
    {
      followUpDraft: created.followUpDraft,
      event: created.event,
      board,
    },
    { status: 201 }
  );
}
