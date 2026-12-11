import { randomBytes, randomUUID } from "node:crypto";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { GmailSendError, sendGmailMessage } from "@/lib/email/gmail";
import {
  evaluateGmailSendPolicy,
  type GmailSendPolicyResult,
  shouldCheckRateLimit,
  type UnsupportedSentenceIssue,
} from "@/lib/email/send-policy";
import {
  getAccessToken,
  GMAIL_SEND_SCOPE,
  IntegrationError,
  markGoogleIntegrationRevoked,
} from "@/lib/integrations/google";
import { markDraftSent } from "@/lib/outreach/board";
import { gmailSendRateLimiter } from "@/lib/rate-limit";
import { getStore, type OverlapStore } from "@/lib/store";
import type { Draft } from "@/lib/types";

export type SendDraftServiceResult =
  | {
      ok: true;
      status: "sent";
      duplicate: true;
      record: {
        draftId: string;
        gmailMessageId: string;
        threadId: string;
        to: string;
        sentAt: string;
        idempotencyKey: string;
      };
    }
  | {
      ok: true;
      status: "sent";
      duplicate: false;
      draftId: string;
      gmailMessageId: string;
      threadId: string;
      to: string;
      sentAt: string;
      idempotencyKey: string;
    }
  | {
      ok: false;
      status: 400 | 401 | 404 | 409 | 412 | 422 | 429 | 502 | 503;
      code: string;
      message: string;
      resetAt?: string;
      retryAfterSeconds?: number;
      unsupportedSentences?: UnsupportedSentenceIssue[];
      matchedEntry?: string;
    };

async function prepareGmailSendPolicyContext(input: {
  userId: string;
  draftId: string;
  to: string;
  confirm: unknown;
  idempotencyKey: string;
  store: OverlapStore;
  dailyCap?: number;
  nowMs?: number;
}) {
  const { userId, draftId, to, confirm, idempotencyKey, store, dailyCap, nowMs } =
    input;
  const draft = await store.getDraft(userId, draftId);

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
    store.listDoNotContact(userId),
    idempotencyKey.trim()
      ? store.getSentEmailByIdempotencyKey(userId, idempotencyKey.trim())
      : Promise.resolve(null),
    draft ? store.getSentEmailByDraftId(userId, draft.id) : Promise.resolve(null),
    store.listSentEmails(userId),
    store.getIntegration(userId, "google"),
    store.getUserSettings(userId),
    draft ? store.getPerson(draft.personId) : Promise.resolve(null),
    store.getProfile(userId),
    store.listFacts(userId),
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

  return {
    draft,
    settings,
    basePolicyInput: {
      userId,
      draft,
      to,
      confirm,
      idempotencyKey,
      dncEntries,
      existingByKey,
      existingByDraft,
      sentEmails,
      dailyCap,
      integration,
      allowedFacts,
      nowMs,
    },
  };
}

/**
 * Evaluates send-policy guards without executing Gmail send or consuming a rate-limit token.
 * Used by MCP "ask" mode to verify recipient, DNC, cap, Gmail connection, and fact-check
 * before creating a pending send request.
 */
export async function preflightDraftGmailSend(input: {
  userId: string;
  draftId: string;
  to: string;
  idempotencyKey: string;
  store?: OverlapStore;
  dailyCap?: number;
  nowMs?: number;
}): Promise<{ draft: Draft | null; decision: GmailSendPolicyResult }> {
  const store = input.store ?? getStore();
  const { draft, basePolicyInput } = await prepareGmailSendPolicyContext({
    ...input,
    confirm: true,
    store,
  });
  const decision = evaluateGmailSendPolicy({
    ...basePolicyInput,
    rateLimitAllowed: true,
  });
  return { draft, decision };
}

/**
 * Shared Gmail send execution used by POST /api/drafts/[id]/gmail-send,
 * human approval of agent pending sends, and MCP send_email in "auto" mode.
 */
export async function sendDraftViaGmail(input: {
  userId: string;
  draftId: string;
  to: string;
  confirm: unknown;
  idempotencyKey: string;
  origin: string;
  store?: OverlapStore;
  fetchFn?: typeof fetch;
  dailyCap?: number;
  nowMs?: number;
  skipRateLimit?: boolean;
}): Promise<SendDraftServiceResult> {
  const store = input.store ?? getStore();
  const { draft, settings, basePolicyInput } =
    await prepareGmailSendPolicyContext({
      ...input,
      store,
    });

  let rateLimitAllowed = true;
  let rateLimitRetryAfterSeconds: number | undefined;
  if (!input.skipRateLimit && shouldCheckRateLimit(basePolicyInput)) {
    const limit = await gmailSendRateLimiter.check(input.userId);
    rateLimitAllowed = limit.allowed;
    rateLimitRetryAfterSeconds = limit.retryAfterSeconds;
  }

  const decision = evaluateGmailSendPolicy({
    ...basePolicyInput,
    rateLimitAllowed,
    rateLimitRetryAfterSeconds,
  });

  if (!decision.ok) {
    return {
      ok: false,
      status: decision.status,
      code: decision.code,
      message: decision.message,
      resetAt: decision.resetAt,
      retryAfterSeconds: decision.retryAfterSeconds,
      unsupportedSentences: decision.unsupportedSentences,
      matchedEntry: decision.matchedEntry,
    };
  }

  if (decision.duplicate) {
    return {
      ok: true,
      status: "sent",
      duplicate: true,
      record: decision.record,
    };
  }

  let accessToken: string;
  try {
    accessToken = await getAccessToken(input.userId, GMAIL_SEND_SCOPE, {
      store,
      fetchFn: input.fetchFn,
      nowMs: input.nowMs,
    });
  } catch (err) {
    if (err instanceof IntegrationError) {
      if (err.code === "reconnect_required") {
        return { ok: false, status: 412, code: "reconnect_required", message: err.message };
      }
      if (err.code === "not_connected" || err.code === "scope_missing") {
        return { ok: false, status: 412, code: "GMAIL_NOT_CONNECTED", message: err.message };
      }
      if (err.code === "not_configured") {
        return { ok: false, status: 503, code: "GOOGLE_NOT_CONFIGURED", message: err.message };
      }
      return { ok: false, status: 502, code: "TOKEN_REFRESH_FAILED", message: err.message };
    }
    return {
      ok: false,
      status: 502,
      code: "TOKEN_REFRESH_FAILED",
      message: "Could not verify Gmail access.",
    };
  }

  const openToken = settings.openTracking
    ? randomBytes(32).toString("base64url")
    : null;
  const openPixelUrl = openToken ? `${input.origin}/api/t/o/${openToken}` : null;

  let sendResult: { gmailMessageId: string; threadId: string };
  try {
    sendResult = await sendGmailMessage({
      accessToken,
      from: decision.fromEmail,
      to: decision.to,
      subject: draft!.subject,
      text: draft!.body,
      openPixelUrl,
      fetchFn: input.fetchFn,
    });
  } catch (err) {
    if (err instanceof GmailSendError) {
      if (err.code === "reconnect_required") {
        await markGoogleIntegrationRevoked(input.userId, store, input.nowMs);
        return {
          ok: false,
          status: 412,
          code: "reconnect_required",
          message: err.message,
        };
      }
      return {
        ok: false,
        status: err.status as 400 | 412 | 502,
        code: err.code,
        message: err.message,
      };
    }
    return {
      ok: false,
      status: 502,
      code: "GMAIL_SEND_FAILED",
      message: "Could not send email through Gmail right now.",
    };
  }

  const sentAtIso = new Date(input.nowMs ?? Date.now()).toISOString();
  await store.saveSentEmail(input.userId, {
    id: randomUUID(),
    userId: input.userId,
    draftId: draft!.id,
    gmailMessageId: sendResult.gmailMessageId,
    threadId: sendResult.threadId,
    toEmail: decision.to,
    fromEmail: decision.fromEmail,
    subject: draft!.subject,
    idempotencyKey: input.idempotencyKey.trim(),
    openToken,
    sentAt: sentAtIso,
    repliedAt: null,
    replyFrom: null,
  });

  if (draft!.toEmail !== decision.to) {
    await store.saveDraft(input.userId, {
      ...draft!,
      toEmail: decision.to,
    });
  }

  await markDraftSent({
    store,
    userId: input.userId,
    draftId: draft!.id,
    note: `Sent from Gmail (${decision.fromEmail}) to ${decision.to}`,
    providerMessageId: sendResult.gmailMessageId,
    origin: input.origin,
    fetchFn: input.fetchFn,
    now: sentAtIso,
  });

  return {
    ok: true,
    status: "sent",
    duplicate: false,
    draftId: draft!.id,
    gmailMessageId: sendResult.gmailMessageId,
    threadId: sendResult.threadId,
    to: decision.to,
    sentAt: sentAtIso,
    idempotencyKey: input.idempotencyKey.trim(),
  };
}
