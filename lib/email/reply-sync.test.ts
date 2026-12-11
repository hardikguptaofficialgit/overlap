import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  encryptToken,
  GMAIL_METADATA_SCOPE,
  GMAIL_SEND_SCOPE,
} from "@/lib/integrations/google";
import { createFileStore } from "@/lib/store";
import { syncGmailReplies } from "./reply-sync";

const SECRET = "reply-sync-test-secret";

describe("lib/email/reply-sync", () => {
  it("marks Replied when external reply arrives after send, ignores self-only messages, and handles 404 & 401", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-reply-sync-"));
    try {
      const store = createFileStore(tmpDir);
      const userId = "u-sync";
      const nowMs = Date.UTC(2026, 11, 11, 12, 0, 0);
      const sentAtIso = new Date(nowMs - 3600_000).toISOString();

      await store.saveIntegration(userId, {
        id: "int-1",
        userId,
        provider: "google",
        grantedScopes: ["openid", "email", GMAIL_SEND_SCOPE, GMAIL_METADATA_SCOPE],
        accessTokenEncrypted: encryptToken("acc-tok", SECRET),
        refreshTokenEncrypted: encryptToken("ref-tok", SECRET),
        expiresAt: new Date(nowMs + 3600_000).toISOString(),
        googleEmail: "alice@gmail.com",
        status: "connected",
        createdAt: sentAtIso,
        updatedAt: sentAtIso,
      });

      // 3 sent drafts: d1 replied, d2 not replied, d3 deleted thread (404)
      for (const [idx, threadId] of [
        ["d1", "th-replied"],
        ["d2", "th-waiting"],
        ["d3", "th-deleted"],
      ] as const) {
        await store.saveDraft(userId, {
          id: idx,
          userId,
          personId: "harshil-mathur",
          companyId: "razorpay",
          toEmail: "harshil@razorpay.com",
          subject: `Subj ${idx}`,
          body: "Hi",
          status: "sent",
          sentAt: sentAtIso,
          createdAt: sentAtIso,
          updatedAt: sentAtIso,
        });
        await store.saveSentEmail(userId, {
          id: `se-${idx}`,
          userId,
          draftId: idx,
          gmailMessageId: `gm-${idx}`,
          threadId,
          toEmail: "harshil@razorpay.com",
          fromEmail: "alice@gmail.com",
          subject: `Subj ${idx}`,
          idempotencyKey: `k-${idx}`,
          openToken: null,
          sentAt: sentAtIso,
          repliedAt: null,
          replyFrom: null,
        });
      }

      const replyTimeMs = nowMs - 1800_000;
      const syncRes = await syncGmailReplies({
        userId,
        userEmail: "alice@overlap.local",
        store,
        authSecret: SECRET,
        nowMs,
        fetchFn: async (input) => {
          const url = String(input);
          if (url.includes("th-replied")) {
            return new Response(
              JSON.stringify({
                id: "th-replied",
                messages: [
                  {
                    id: "m1",
                    internalDate: String(new Date(sentAtIso).getTime()),
                    payload: {
                      headers: [{ name: "From", value: "Alice <alice@gmail.com>" }],
                    },
                  },
                  {
                    id: "m2",
                    internalDate: String(replyTimeMs),
                    payload: {
                      headers: [
                        { name: "From", value: "Harshil <harshil@razorpay.com>" },
                      ],
                    },
                  },
                ],
              }),
              { status: 200 }
            );
          }
          if (url.includes("th-waiting")) {
            return new Response(
              JSON.stringify({
                id: "th-waiting",
                messages: [
                  {
                    id: "m1",
                    internalDate: String(new Date(sentAtIso).getTime()),
                    payload: {
                      headers: [{ name: "From", value: "alice@gmail.com" }],
                    },
                  },
                ],
              }),
              { status: 200 }
            );
          }
          if (url.includes("th-deleted")) {
            return new Response("Not Found", { status: 404 });
          }
          return new Response("Unexpected", { status: 500 });
        },
      });

      assert.equal(syncRes.ok, true);
      assert.equal(syncRes.checked, 3);
      assert.equal(syncRes.repliesFound, 1);
      assert.equal(syncRes.deletedThreads, 1);
      assert.equal(syncRes.lastReplySyncAt, new Date(nowMs).toISOString());

      const d1 = await store.getDraft(userId, "d1");
      assert.equal(d1?.status, "replied");
      assert.equal(d1?.repliedAt, new Date(replyTimeMs).toISOString());

      const se1 = await store.getSentEmailByDraftId(userId, "d1");
      assert.equal(se1?.replyFrom, "harshil@razorpay.com");

      const d2 = await store.getDraft(userId, "d2");
      assert.equal(d2?.status, "sent");

      // 401 marks integration revoked and returns reconnect_required gracefully
      const revokedRes = await syncGmailReplies({
        userId,
        store,
        authSecret: SECRET,
        nowMs: nowMs + 60_000,
        fetchFn: async () => new Response("Unauthorized", { status: 401 }),
      });
      assert.equal(revokedRes.ok, false);
      assert.equal(revokedRes.code, "reconnect_required");
      assert.equal((await store.getIntegration(userId, "google"))?.status, "revoked");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
