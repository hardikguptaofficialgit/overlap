import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { GET as getOpenPixel } from "@/app/api/t/o/[token]/route";
import { createFileStore } from "@/lib/store";
import {
  createPixelGifResponse,
  recordOpenForToken,
  TRANSPARENT_GIF_BYTES,
} from "./open-pixel";

describe("lib/email/open-pixel", () => {
  it("returns 43-byte transparent GIF with no-store for unknown tokens", async () => {
    assert.equal(TRANSPARENT_GIF_BYTES.length, 43);

    const res = await getOpenPixel(
      new Request("http://localhost:3000/api/t/o/unknown-token-123"),
      { params: Promise.resolve({ token: "unknown-token-123" }) }
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/gif");
    assert.ok(res.headers.get("cache-control")?.includes("no-store"));
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.length, 43);
    assert.deepEqual(buf, TRANSPARENT_GIF_BYTES);
  });

  it("ignores opens within 10s of send and records opens after 10s", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-pixel-test-"));
    try {
      const store = createFileStore(tmpDir);
      const userId = "u-pixel";
      const sentAtMs = Date.UTC(2026, 11, 11, 10, 0, 0);
      const sentAtIso = new Date(sentAtMs).toISOString();

      await store.saveSentEmail(userId, {
        id: "se-1",
        userId,
        draftId: "d-1",
        gmailMessageId: "gm-1",
        threadId: "th-1",
        toEmail: "founder@startup.in",
        fromEmail: "alice@gmail.com",
        subject: "Hi",
        idempotencyKey: "k-1",
        openToken: "secret-open-token-32b",
        sentAt: sentAtIso,
        repliedAt: null,
        replyFrom: null,
      });

      // Within 10s -> ignored
      const early = await recordOpenForToken({
        token: "secret-open-token-32b",
        userAgent: "GoogleImageProxy",
        store,
        nowMs: sentAtMs + 5_000,
      });
      assert.equal(early.recorded, false);
      assert.equal((await store.listEmailOpens(userId)).length, 0);

      // Unknown token -> ignored without error
      const unknown = await recordOpenForToken({
        token: "missing-token",
        store,
        nowMs: sentAtMs + 30_000,
      });
      assert.equal(unknown.recorded, false);

      // After 10s -> recorded
      const valid = await recordOpenForToken({
        token: "secret-open-token-32b",
        userAgent: "GoogleImageProxy",
        store,
        nowMs: sentAtMs + 15_000,
      });
      assert.equal(valid.recorded, true);
      const opens = await store.listEmailOpens(userId, "se-1");
      assert.equal(opens.length, 1);
      assert.equal(opens[0]?.draftId, "d-1");

      const gifRes = createPixelGifResponse();
      assert.equal(gifRes.status, 200);
      assert.equal(gifRes.headers.get("content-type"), "image/gif");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
