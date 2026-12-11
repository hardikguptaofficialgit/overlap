import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { getRequestOrigin } from "@/lib/integrations/google";
import {
  addDraftNote,
  loadUserBoardState,
  markDraftMeetingBooked,
  markDraftReplied,
  markDraftSent,
  moveDraftBackToDrafted,
} from "@/lib/outreach/board";
import { getStore } from "@/lib/store";
import { routeIdSchema, trackCardPatchSchema } from "@/lib/validation";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid draft id.");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = trackCardPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid board action."
    );
  }

  const store = getStore();
  const draftId = validId.data;
  const origin = getRequestOrigin(request);

  let result: Awaited<ReturnType<typeof markDraftSent>> | null = null;
  let noteEvent: Awaited<ReturnType<typeof addDraftNote>> | null = null;

  switch (parsed.data.action) {
    case "mark_sent":
      result = await markDraftSent({
        store,
        userId: user.id,
        draftId,
        note: parsed.data.note,
        origin,
      });
      if (!result) {
        return apiError(404, "NOT_FOUND", "Draft not found.");
      }
      break;
    case "mark_replied":
      result = await markDraftReplied({
        store,
        userId: user.id,
        draftId,
        note: parsed.data.note,
      });
      if (!result) {
        return apiError(404, "NOT_FOUND", "Draft not found.");
      }
      break;
    case "back_to_drafted":
      result = await moveDraftBackToDrafted({
        store,
        userId: user.id,
        draftId,
        note: parsed.data.note,
      });
      if (!result) {
        return apiError(404, "NOT_FOUND", "Draft not found.");
      }
      break;
    case "meeting_booked":
      result = await markDraftMeetingBooked({
        store,
        userId: user.id,
        draftId,
        note: parsed.data.note,
      });
      if (!result) {
        return apiError(404, "NOT_FOUND", "Draft not found.");
      }
      break;
    case "add_note":
      noteEvent = await addDraftNote({
        store,
        userId: user.id,
        draftId,
        note: parsed.data.note,
      });
      if (!noteEvent) {
        return apiError(404, "NOT_FOUND", "Draft not found.");
      }
      break;
  }

  const board = await loadUserBoardState(user.id, store);

  return Response.json({
    draft: result?.draft ?? null,
    event: result?.event ?? noteEvent,
    board,
  });
}
