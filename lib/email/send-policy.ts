import { z } from "zod";
import { factCheckDraft } from "@/lib/draft/factcheck";
import type { AllowedFact } from "@/lib/draft/facts";
import { isRecipientBlockedByDnc } from "@/lib/email/dnc";
import { GMAIL_SEND_SCOPE } from "@/lib/integrations/google";
import type {
  DoNotContactEntry,
  Draft,
  SentEmailRecord,
  UserIntegration,
} from "@/lib/types";

export const DEFAULT_GMAIL_DAILY_CAP = 20;
const IST_OFFSET_MS = 330 * 60 * 1000; // Asia/Kolkata is fixed UTC+05:30
const recipientEmailSchema = z.string().trim().toLowerCase().email().max(200);

export interface UnsupportedSentenceIssue {
  text: string;
  offendingPhrases: string[];
  reason: string;
}

export function getGmailDailyCap(rawEnv = process.env.GMAIL_DAILY_CAP): number {
  const parsed = Number.parseInt(rawEnv?.trim() ?? "", 10);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_GMAIL_DAILY_CAP;
}

/** Returns UTC start/reset timestamps for the current calendar day in Asia/Kolkata. */
export function getKolkataDayWindow(nowMs = Date.now()): {
  dayKey: string;
  startMs: number;
  endMs: number;
  resetAt: string;
} {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  const day = ist.getUTCDate();
  const startMs = Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endMs = Date.UTC(year, month, day + 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  const mm = String(month + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return {
    dayKey: `${year}-${mm}-${dd}`,
    startMs,
    endMs,
    resetAt: new Date(endMs).toISOString(),
  };
}

/** Counts how many sent Gmail records occurred in the current Asia/Kolkata day. */
export function countSentTodayKolkata(
  sentEmails: ReadonlyArray<SentEmailRecord>,
  nowMs = Date.now()
): number {
  const { startMs, endMs } = getKolkataDayWindow(nowMs);
  let count = 0;
  for (const item of sentEmails) {
    const ms = new Date(item.sentAt).getTime();
    if (!Number.isNaN(ms) && ms >= startMs && ms < endMs) {
      count += 1;
    }
  }
  return count;
}

export interface GmailSendPolicyInput {
  userId: string;
  draft: Draft | null;
  to: string;
  confirm: unknown;
  idempotencyKey: string;
  dncEntries: ReadonlyArray<DoNotContactEntry>;
  existingByKey: SentEmailRecord | null;
  existingByDraft: SentEmailRecord | null;
  sentEmails: ReadonlyArray<SentEmailRecord>;
  dailyCap?: number;
  rateLimitAllowed: boolean;
  rateLimitRetryAfterSeconds?: number;
  integration: UserIntegration | null;
  allowedFacts: AllowedFact[];
  nowMs?: number;
}

export type GmailSendPolicyResult =
  | {
      ok: true;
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
      duplicate: false;
      to: string;
      fromEmail: string;
      remainingToday: number;
    }
  | {
      ok: false;
      status: 400 | 401 | 404 | 409 | 412 | 422 | 429;
      code: string;
      message: string;
      resetAt?: string;
      retryAfterSeconds?: number;
      unsupportedSentences?: UnsupportedSentenceIssue[];
      matchedEntry?: string;
    };

/**
 * Pure guard evaluator for Gmail sends (reused by API routes and MCP).
 * Enforces checks in strict order:
 * 1. requireUser
 * 2. draft ownership (404)
 * 3. confirm === true (400 CONFIRM_REQUIRED)
 * 4. valid recipient email (400 INVALID_RECIPIENT)
 * 5. non-empty idempotencyKey (400 VALIDATION_ERROR)
 * 6. do-not-contact email / @domain (409 DO_NOT_CONTACT)
 * 7. idempotency / already-sent draft (200 duplicate:true)
 * 8. daily cap per Asia/Kolkata day (429 DAILY_CAP with resetAt)
 * 9. per-minute rate limit (429 RATE_LIMITED)
 * 10. Gmail connected with gmail.send (412 GMAIL_NOT_CONNECTED / reconnect_required)
 * 11. non-empty subject & body (400 EMPTY_DRAFT)
 * 12. fact-check has zero unsupported sentences (422 UNSUPPORTED_FACTS with list)
 */
export function evaluateGmailSendPolicy(
  input: GmailSendPolicyInput
): GmailSendPolicyResult {
  const nowMs = input.nowMs ?? Date.now();

  if (!input.userId.trim()) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }

  if (!input.draft || input.draft.userId !== input.userId) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "Draft not found.",
    };
  }

  if (input.confirm !== true) {
    return {
      ok: false,
      status: 400,
      code: "CONFIRM_REQUIRED",
      message: "Explicit confirmation is required before sending.",
    };
  }

  const parsedTo = recipientEmailSchema.safeParse(input.to);
  if (!parsedTo.success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_RECIPIENT",
      message: "Recipient address must be a valid email.",
    };
  }
  const normalizedTo = parsedTo.data;

  const cleanIdempotencyKey = input.idempotencyKey.trim();
  if (!cleanIdempotencyKey) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: "idempotencyKey is required.",
    };
  }

  const dncHit = isRecipientBlockedByDnc(normalizedTo, input.dncEntries);
  if (dncHit) {
    return {
      ok: false,
      status: 409,
      code: "DO_NOT_CONTACT",
      message: `Recipient matches your do-not-contact rule (${dncHit.entry}).`,
      matchedEntry: dncHit.entry,
    };
  }

  const existingRecord = input.existingByKey ?? input.existingByDraft;
  if (existingRecord) {
    return {
      ok: true,
      duplicate: true,
      record: {
        draftId: existingRecord.draftId,
        gmailMessageId: existingRecord.gmailMessageId,
        threadId: existingRecord.threadId,
        to: existingRecord.toEmail,
        sentAt: existingRecord.sentAt,
        idempotencyKey: existingRecord.idempotencyKey,
      },
    };
  }

  if (input.draft.status === "sent" || input.draft.status === "replied") {
    return {
      ok: true,
      duplicate: true,
      record: {
        draftId: input.draft.id,
        gmailMessageId: input.draft.providerMessageId ?? "",
        threadId: "",
        to: input.draft.toEmail ?? normalizedTo,
        sentAt: input.draft.sentAt ?? input.draft.updatedAt,
        idempotencyKey: cleanIdempotencyKey,
      },
    };
  }

  const cap = input.dailyCap ?? getGmailDailyCap();
  const sentToday = countSentTodayKolkata(input.sentEmails, nowMs);
  const { resetAt } = getKolkataDayWindow(nowMs);
  if (sentToday >= cap) {
    return {
      ok: false,
      status: 429,
      code: "DAILY_CAP",
      message: `Daily Gmail limit of ${cap} sends reached for today. Resets after midnight IST.`,
      resetAt,
    };
  }

  if (!input.rateLimitAllowed) {
    const retryAfter = Math.max(1, input.rateLimitRetryAfterSeconds ?? 60);
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      message: `Too many send requests. Try again in ${retryAfter}s.`,
      retryAfterSeconds: retryAfter,
    };
  }

  if (!input.integration) {
    return {
      ok: false,
      status: 412,
      code: "GMAIL_NOT_CONNECTED",
      message: "Connect your Gmail account in Settings before sending.",
    };
  }

  if (input.integration.status === "revoked") {
    return {
      ok: false,
      status: 412,
      code: "reconnect_required",
      message: "Your Gmail access was revoked. Reconnect Gmail in Settings.",
    };
  }

  if (
    !input.integration.grantedScopes.includes(GMAIL_SEND_SCOPE) ||
    !input.integration.googleEmail
  ) {
    return {
      ok: false,
      status: 412,
      code: "GMAIL_NOT_CONNECTED",
      message:
        "Gmail send permission is missing. Connect Gmail in Settings first.",
    };
  }

  if (!input.draft.subject.trim() || !input.draft.body.trim()) {
    return {
      ok: false,
      status: 400,
      code: "EMPTY_DRAFT",
      message: "Add a subject and body before sending.",
    };
  }

  const factCheck = factCheckDraft({
    body: input.draft.body,
    allowedFacts: input.allowedFacts,
    generatedSentences: input.draft.generatedSentences,
  });

  if (!factCheck.allBacked) {
    const unsupportedSentences = factCheck.sentences
      .filter((s) => s.status === "unsupported")
      .map((s) => ({
        text: s.text,
        offendingPhrases: s.offendingPhrases,
        reason: s.reason,
      }));
    return {
      ok: false,
      status: 422,
      code: "UNSUPPORTED_FACTS",
      message:
        "Edit or ground unsupported sentences in your draft before sending.",
      unsupportedSentences,
    };
  }

  return {
    ok: true,
    duplicate: false,
    to: normalizedTo,
    fromEmail: input.integration.googleEmail,
    remainingToday: Math.max(0, cap - sentToday),
  };
}

/**
 * Returns true when pre-rate-limit checks pass (ownership, confirm, valid email,
 * idempotencyKey, not DNC-blocked, not duplicate, and under daily cap) so the
 * caller only consumes a rate-limit token when ready to check Gmail/fact-check.
 */
export function shouldCheckRateLimit(
  input: Omit<GmailSendPolicyInput, "rateLimitAllowed">
): boolean {
  const preCheck = evaluateGmailSendPolicy({
    ...input,
    rateLimitAllowed: true,
  });
  if (!preCheck.ok) {
    return (
      preCheck.code === "GMAIL_NOT_CONNECTED" ||
      preCheck.code === "reconnect_required" ||
      preCheck.code === "EMPTY_DRAFT" ||
      preCheck.code === "UNSUPPORTED_FACTS"
    );
  }
  return !preCheck.duplicate;
}
