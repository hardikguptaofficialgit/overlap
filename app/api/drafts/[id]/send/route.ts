import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  SendEmailError,
  formatPlainTextAsHtml,
  sendTestEmail,
} from "@/lib/email/send-test";
import { SendGuardError } from "@/lib/guards/send-guard";
import { markDraftSent } from "@/lib/outreach/board";
import { draftSendRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import { draftSendSchema, routeIdSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await draftSendRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many test sends. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid draft id.");
  }

  let rawBody: unknown = {};
  try {
    const rawText = await request.text();
    if (rawText.trim()) {
      rawBody = JSON.parse(rawText);
    }
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = draftSendSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid send payload."
    );
  }

  const store = getStore();
  const draft = await store.getDraft(user.id, validId.data);
  if (!draft) {
    return apiError(404, "NOT_FOUND", "Draft not found.");
  }

  const sessionEmail = user.email?.trim() ?? "";
  if (!sessionEmail) {
    return apiError(
      400,
      "MISSING_SESSION_EMAIL",
      "Your signed-in account does not have an email address."
    );
  }

  if (
    parsed.data.to !== undefined &&
    parsed.data.to.toLowerCase() !== sessionEmail.toLowerCase()
  ) {
    return apiError(
      403,
      "SEND_RESTRICTED_TO_SELF",
      "Outbound sending is restricted to your own signed-in email address."
    );
  }

  if (draft.status === "sent" || draft.status === "replied") {
    return apiError(
      409,
      "ALREADY_SENT",
      "This draft has already been sent."
    );
  }

  if (!draft.subject.trim() || !draft.body.trim()) {
    return apiError(
      400,
      "EMPTY_DRAFT",
      "Add a subject and body before sending a test email."
    );
  }

  let sendResult: { id: string };
  try {
    sendResult = await sendTestEmail({
      userId: user.id,
      to: sessionEmail,
      testEmail: sessionEmail,
      subject: draft.subject,
      text: draft.body,
      html: formatPlainTextAsHtml(draft.body),
    });
  } catch (err) {
    if (err instanceof SendGuardError) {
      return apiError(403, err.code, err.message);
    }
    if (err instanceof SendEmailError) {
      if (err.code === "SEND_NOT_CONFIGURED") {
        return apiError(503, err.code, err.message);
      }
      if (err.code === "INVALID_EMAIL_CONTENT") {
        return apiError(400, err.code, err.message);
      }
      return apiError(502, err.code, err.message);
    }
    return apiError(
      502,
      "SEND_FAILED",
      "Could not send test email right now. Please try again."
    );
  }

  const updated = await markDraftSent({
    store,
    userId: user.id,
    draftId: draft.id,
    note: "Test email sent to your email",
    providerMessageId: sendResult.id,
  });

  if (!updated) {
    return apiError(404, "NOT_FOUND", "Draft not found.");
  }

  return Response.json({
    id: sendResult.id,
    sentAt: updated.draft.sentAt,
    draftId: updated.draft.id,
  });
}
