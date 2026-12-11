import { randomBytes, randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { GmailSendError, sendGmailMessage } from "@/lib/email/gmail";
import {
  evaluateGmailSendPolicy,
  shouldCheckRateLimit,
} from "@/lib/email/send-policy";
import {
  getAccessToken,
  getRequestOrigin,
  GMAIL_SEND_SCOPE,
  IntegrationError,
  markGoogleIntegrationRevoked,
} from "@/lib/integrations/google";
import { markDraftSent } from "@/lib/outreach/board";
import { gmailSendRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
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

  const store = getStore();
  const draft = await store.getDraft(user.id, validId.data);

  const [
    dncEntries,
    existingByKey,
    existingByDraft,
    sentEmails,
    integration,
    settings,
    personRecord,
    profile,
    allFacts,
  ] = await Promise.all([
    store.listDoNotContact(user.id),
    parsed.data.idempotencyKey
      ? store.getSentEmailByIdempotencyKey(user.id, parsed.data.idempotencyKey)
      : Promise.resolve(null),
    draft ? store.getSentEmailByDraftId(user.id, draft.id) : Promise.resolve(null),
    store.listSentEmails(user.id),
    store.getIntegration(user.id, "google"),
    store.getUserSettings(user.id),
    draft ? store.getPerson(draft.personId) : Promise.resolve(null),
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);

  const profileFacts = allFacts.filter(
    (f) => f.personId === null && f.companyId === null
  );
  const allowedFacts = personRecord
    ? buildAllowedFacts({
        profile,
        facts: profileFacts,
        person: personRecord.person,
        company: personRecord.company,
      })
    : [];

  const basePolicyInput = {
    userId: user.id,
    draft,
    to: parsed.data.to,
    confirm: parsed.data.confirm,
    idempotencyKey: parsed.data.idempotencyKey,
    dncEntries,
    existingByKey,
    existingByDraft,
    sentEmails,
    integration,
    allowedFacts,
  };

  let rateLimitAllowed = true;
  let rateLimitRetryAfterSeconds: number | undefined;
  if (shouldCheckRateLimit(basePolicyInput)) {
    const limit = await gmailSendRateLimiter.check(user.id);
    rateLimitAllowed = limit.allowed;
    rateLimitRetryAfterSeconds = limit.retryAfterSeconds;
  }

  const decision = evaluateGmailSendPolicy({
    ...basePolicyInput,
    rateLimitAllowed,
    rateLimitRetryAfterSeconds,
  });

  if (!decision.ok) {
    if (decision.code === "DAILY_CAP") {
      return Response.json(
        {
          error: { code: decision.code, message: decision.message },
          resetAt: decision.resetAt,
        },
        { status: 429 }
      );
    }
    if (decision.code === "UNSUPPORTED_FACTS") {
      return Response.json(
        {
          error: { code: decision.code, message: decision.message },
          unsupportedSentences: decision.unsupportedSentences ?? [],
        },
        { status: 422 }
      );
    }
    if (decision.code === "RATE_LIMITED") {
      return apiError(429, decision.code, decision.message, {
        "Retry-After": String(decision.retryAfterSeconds ?? 60),
      });
    }
    return apiError(decision.status, decision.code, decision.message);
  }

  if (decision.duplicate) {
    return Response.json({
      duplicate: true,
      ...decision.record,
    });
  }

  let accessToken: string;
  try {
    accessToken = await getAccessToken(user.id, GMAIL_SEND_SCOPE, { store });
  } catch (err) {
    if (err instanceof IntegrationError) {
      if (err.code === "reconnect_required") {
        return apiError(412, "reconnect_required", err.message);
      }
      if (err.code === "not_connected" || err.code === "scope_missing") {
        return apiError(412, "GMAIL_NOT_CONNECTED", err.message);
      }
      if (err.code === "not_configured") {
        return apiError(503, "GOOGLE_NOT_CONFIGURED", err.message);
      }
      return apiError(502, "TOKEN_REFRESH_FAILED", err.message);
    }
    return apiError(502, "TOKEN_REFRESH_FAILED", "Could not verify Gmail access.");
  }

  const openToken = settings.openTracking
    ? randomBytes(32).toString("base64url")
    : null;
  const origin = getRequestOrigin(request);
  const openPixelUrl = openToken ? `${origin}/api/t/o/${openToken}` : null;

  let sendResult: { gmailMessageId: string; threadId: string };
  try {
    sendResult = await sendGmailMessage({
      accessToken,
      from: decision.fromEmail,
      to: decision.to,
      subject: draft!.subject,
      text: draft!.body,
      openPixelUrl,
    });
  } catch (err) {
    if (err instanceof GmailSendError) {
      if (err.code === "reconnect_required") {
        await markGoogleIntegrationRevoked(user.id, store);
        return apiError(412, "reconnect_required", err.message);
      }
      return apiError(err.status, err.code, err.message);
    }
    return apiError(
      502,
      "GMAIL_SEND_FAILED",
      "Could not send email through Gmail right now."
    );
  }

  const sentAtIso = new Date().toISOString();
  await store.saveSentEmail(user.id, {
    id: randomUUID(),
    userId: user.id,
    draftId: draft!.id,
    gmailMessageId: sendResult.gmailMessageId,
    threadId: sendResult.threadId,
    toEmail: decision.to,
    fromEmail: decision.fromEmail,
    subject: draft!.subject,
    idempotencyKey: parsed.data.idempotencyKey,
    openToken,
    sentAt: sentAtIso,
    repliedAt: null,
    replyFrom: null,
  });

  if (draft!.toEmail !== decision.to) {
    await store.saveDraft(user.id, {
      ...draft!,
      toEmail: decision.to,
    });
  }

  await markDraftSent({
    store,
    userId: user.id,
    draftId: draft!.id,
    note: `Sent from Gmail (${decision.fromEmail}) to ${decision.to}`,
    providerMessageId: sendResult.gmailMessageId,
    origin,
    now: sentAtIso,
  });

  return Response.json({
    duplicate: false,
    draftId: draft!.id,
    gmailMessageId: sendResult.gmailMessageId,
    threadId: sendResult.threadId,
    to: decision.to,
    sentAt: sentAtIso,
    idempotencyKey: parsed.data.idempotencyKey,
  });
}
