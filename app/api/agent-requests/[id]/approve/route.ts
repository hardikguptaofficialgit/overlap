import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { sendDraftViaGmail } from "@/lib/email/send-service";
import { getRequestOrigin } from "@/lib/integrations/google";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

export async function POST(
  request: Request,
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

  const approved = await store.savePendingSend(user.id, {
    ...pending,
    status: "approved",
  });

  const sendResult = await sendDraftViaGmail({
    userId: user.id,
    draftId: pending.draftId,
    to: pending.to,
    confirm: true,
    idempotencyKey: pending.idempotencyKey || `pending-${pending.id}`,
    origin: getRequestOrigin(request),
    store,
  });

  const resolvedAt = new Date().toISOString();

  if (!sendResult.ok) {
    const failed = await store.savePendingSend(user.id, {
      ...approved,
      status: "failed",
      resolvedAt,
      errorMessage: sendResult.message,
    });
    return Response.json(
      {
        error: { code: sendResult.code, message: sendResult.message },
        request: failed,
      },
      { status: sendResult.status }
    );
  }

  const gmailMessageId = sendResult.duplicate
    ? sendResult.record.gmailMessageId
    : sendResult.gmailMessageId;

  const sent = await store.savePendingSend(user.id, {
    ...approved,
    status: "sent",
    resolvedAt,
    gmailMessageId,
  });

  return Response.json({
    request: sent,
    sendResult,
  });
}
