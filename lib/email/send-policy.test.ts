import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AllowedFact } from "@/lib/draft/facts";
import { GMAIL_SEND_SCOPE } from "@/lib/integrations/google";
import type {
  DoNotContactEntry,
  Draft,
  SentEmailRecord,
  UserIntegration,
} from "@/lib/types";
import {
  countSentTodayKolkata,
  evaluateGmailSendPolicy,
  getKolkataDayWindow,
} from "./send-policy";

const nowIso = "2026-12-11T10:00:00.000Z"; // 15:30 IST on 2026-12-11
const nowMs = new Date(nowIso).getTime();

const baseDraft: Draft = {
  id: "draft-1",
  userId: "u1",
  personId: "harshil-mathur",
  companyId: "razorpay",
  toEmail: "harshil@razorpay.com",
  subject: "IIT Roorkee + Razorpay",
  body: "Hi Harshil,\n\nI noticed we both care about payments.\n\nBest, Alice",
  status: "draft",
  createdAt: nowIso,
  updatedAt: nowIso,
};

const baseIntegration: UserIntegration = {
  id: "int-1",
  userId: "u1",
  provider: "google",
  grantedScopes: ["openid", "email", GMAIL_SEND_SCOPE],
  accessTokenEncrypted: "enc",
  refreshTokenEncrypted: "ref",
  expiresAt: "2026-12-11T11:00:00.000Z",
  googleEmail: "alice@gmail.com",
  status: "connected",
  createdAt: nowIso,
  updatedAt: nowIso,
};

const allowedFacts: AllowedFact[] = [
  {
    id: "f1",
    text: "Razorpay",
    source: "Company site / public info",
    role: "company_name",
    value: "Razorpay",
  },
  {
    id: "f2",
    text: "Alice",
    source: "Your CV",
    role: "user_name",
    value: "Alice",
  },
];

describe("lib/email/send-policy", () => {
  it("enforces every guard in strict order", () => {
    const baseInput = {
      userId: "u1",
      draft: baseDraft,
      to: "harshil@razorpay.com",
      confirm: true,
      idempotencyKey: "key-1",
      dncEntries: [] as DoNotContactEntry[],
      existingByKey: null as SentEmailRecord | null,
      existingByDraft: null as SentEmailRecord | null,
      sentEmails: [] as SentEmailRecord[],
      dailyCap: 20,
      rateLimitAllowed: true,
      integration: baseIntegration,
      allowedFacts,
      nowMs,
    };

    // 1. Ownership (404)
    const notOwner = evaluateGmailSendPolicy({
      ...baseInput,
      draft: { ...baseDraft, userId: "other-user" },
    });
    assert.equal(notOwner.ok, false);
    if (!notOwner.ok) assert.equal(notOwner.status, 404);

    // 2. Confirm literal true (400 CONFIRM_REQUIRED)
    const noConfirm = evaluateGmailSendPolicy({
      ...baseInput,
      confirm: false,
    });
    assert.equal(noConfirm.ok, false);
    if (!noConfirm.ok) {
      assert.equal(noConfirm.status, 400);
      assert.equal(noConfirm.code, "CONFIRM_REQUIRED");
    }

    // 3. Invalid email (400 INVALID_RECIPIENT)
    const badEmail = evaluateGmailSendPolicy({
      ...baseInput,
      to: "not-an-email",
    });
    assert.equal(badEmail.ok, false);
    if (!badEmail.ok) assert.equal(badEmail.status, 400);

    // 4. DNC by exact email or @domain (409 DO_NOT_CONTACT)
    const dncEmail = evaluateGmailSendPolicy({
      ...baseInput,
      dncEntries: [
        {
          id: "d1",
          userId: "u1",
          entry: "harshil@razorpay.com",
          kind: "email",
          createdAt: nowIso,
        },
      ],
    });
    assert.equal(dncEmail.ok, false);
    if (!dncEmail.ok) {
      assert.equal(dncEmail.status, 409);
      assert.equal(dncEmail.code, "DO_NOT_CONTACT");
    }

    const dncDomain = evaluateGmailSendPolicy({
      ...baseInput,
      dncEntries: [
        {
          id: "d2",
          userId: "u1",
          entry: "@razorpay.com",
          kind: "domain",
          createdAt: nowIso,
        },
      ],
    });
    assert.equal(dncDomain.ok, false);
    if (!dncDomain.ok) assert.equal(dncDomain.status, 409);

    // 5. Idempotency duplicate (same key -> 200 duplicate:true)
    const existingSent: SentEmailRecord = {
      id: "se-1",
      userId: "u1",
      draftId: "draft-1",
      gmailMessageId: "gm-1",
      threadId: "th-1",
      toEmail: "harshil@razorpay.com",
      fromEmail: "alice@gmail.com",
      subject: "IIT Roorkee + Razorpay",
      idempotencyKey: "key-1",
      openToken: null,
      sentAt: nowIso,
      repliedAt: null,
      replyFrom: null,
    };
    const dupKey = evaluateGmailSendPolicy({
      ...baseInput,
      existingByKey: existingSent,
      // Even if cap is hit, duplicate key returns existing record first
      dailyCap: 1,
      sentEmails: [existingSent],
    });
    assert.equal(dupKey.ok, true);
    if (dupKey.ok) {
      assert.equal(dupKey.duplicate, true);
      if (dupKey.duplicate) assert.equal(dupKey.record.gmailMessageId, "gm-1");
    }

    // 6. Daily cap per Asia/Kolkata day (429 DAILY_CAP with resetAt)
    const todaySentList: SentEmailRecord[] = Array.from({ length: 2 }, (_, i) => ({
      ...existingSent,
      id: `se-${i}`,
      draftId: `other-${i}`,
      idempotencyKey: `k-${i}`,
    }));
    const capHit = evaluateGmailSendPolicy({
      ...baseInput,
      dailyCap: 2,
      sentEmails: todaySentList,
    });
    assert.equal(capHit.ok, false);
    if (!capHit.ok) {
      assert.equal(capHit.status, 429);
      assert.equal(capHit.code, "DAILY_CAP");
      assert.ok(capHit.resetAt);
    }

    // 7. Rate limit 5/min (429 RATE_LIMITED)
    const rateLimited = evaluateGmailSendPolicy({
      ...baseInput,
      rateLimitAllowed: false,
      rateLimitRetryAfterSeconds: 42,
    });
    assert.equal(rateLimited.ok, false);
    if (!rateLimited.ok) {
      assert.equal(rateLimited.status, 429);
      assert.equal(rateLimited.code, "RATE_LIMITED");
    }

    // 8. Gmail not connected / revoked (412)
    const notConn = evaluateGmailSendPolicy({
      ...baseInput,
      integration: null,
    });
    assert.equal(notConn.ok, false);
    if (!notConn.ok) {
      assert.equal(notConn.status, 412);
      assert.equal(notConn.code, "GMAIL_NOT_CONNECTED");
    }
    const revoked = evaluateGmailSendPolicy({
      ...baseInput,
      integration: { ...baseIntegration, status: "revoked" },
    });
    assert.equal(revoked.ok, false);
    if (!revoked.ok) {
      assert.equal(revoked.status, 412);
      assert.equal(revoked.code, "reconnect_required");
    }

    // 9. Unsupported sentences (422 with list)
    const unsupported = evaluateGmailSendPolicy({
      ...baseInput,
      draft: {
        ...baseDraft,
        body: "Hi Harshil,\n\nI built systems at Goldman Sachs in 2022.\n\nBest, Alice",
      },
    });
    assert.equal(unsupported.ok, false);
    if (!unsupported.ok) {
      assert.equal(unsupported.status, 422);
      assert.equal(unsupported.code, "UNSUPPORTED_FACTS");
      assert.ok((unsupported.unsupportedSentences?.length ?? 0) >= 1);
    }

    // 10. All guards pass
    const valid = evaluateGmailSendPolicy(baseInput);
    assert.equal(valid.ok, true);
    if (valid.ok && !valid.duplicate) {
      assert.equal(valid.to, "harshil@razorpay.com");
      assert.equal(valid.fromEmail, "alice@gmail.com");
      assert.equal(valid.remainingToday, 20);
    }
  });

  it("computes Asia/Kolkata day window accurately across IST midnight", () => {
    // 2026-12-11T18:40:00Z is 2026-12-12 00:10 IST
    const afterIstMidnight = new Date("2026-12-11T18:40:00.000Z").getTime();
    const win = getKolkataDayWindow(afterIstMidnight);
    assert.equal(win.dayKey, "2026-12-12");

    const beforeMidnightRec: SentEmailRecord = {
      id: "se-before",
      userId: "u1",
      draftId: "d1",
      gmailMessageId: "gm1",
      threadId: "th1",
      toEmail: "a@b.com",
      fromEmail: "x@gmail.com",
      subject: "Hi",
      idempotencyKey: "k1",
      openToken: null,
      // 2026-12-11T18:20:00Z = 2026-12-11 23:50 IST (previous IST day)
      sentAt: "2026-12-11T18:20:00.000Z",
      repliedAt: null,
      replyFrom: null,
    };
    assert.equal(countSentTodayKolkata([beforeMidnightRec], afterIstMidnight), 0);
  });
});
