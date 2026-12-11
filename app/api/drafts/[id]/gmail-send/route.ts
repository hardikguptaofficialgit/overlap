import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { sendDraftViaGmail } from "@/lib/email/send-service";
import { getRequestOrigin } from "@/lib/integrations/google";
import { gmailSendSchema, routeIdSchema } from "@/lib/validation";

export async function POST(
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

  const parsed = gmailSendSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid Gmail send payload."
    );
  }

  const result = await sendDraftViaGmail({
    userId: user.id,
    draftId: validId.data,
    to: parsed.data.to,
    confirm: parsed.data.confirm,
    idempotencyKey: parsed.data.idempotencyKey,
    origin: getRequestOrigin(request),
  });

  if (!result.ok) {
    if (result.code === "DAILY_CAP") {
      return Response.json(
        {
          error: { code: result.code, message: result.message },
          resetAt: result.resetAt,
        },
        { status: 429 }
      );
    }
    if (result.code === "UNSUPPORTED_FACTS") {
      return Response.json(
        {
          error: { code: result.code, message: result.message },
          unsupportedSentences: result.unsupportedSentences ?? [],
        },
        { status: 422 }
      );
    }
    if (result.code === "RATE_LIMITED") {
      return apiError(429, result.code, result.message, {
        "Retry-After": String(result.retryAfterSeconds ?? 60),
      });
    }
    return apiError(result.status, result.code, result.message);
  }

  if (result.duplicate) {
    return Response.json({
      status: "sent",
      duplicate: true,
      ...result.record,
    });
  }

  return Response.json({
    status: "sent",
    duplicate: false,
    draftId: result.draftId,
    gmailMessageId: result.gmailMessageId,
    threadId: result.threadId,
    to: result.to,
    sentAt: result.sentAt,
    idempotencyKey: result.idempotencyKey,
  });
}
