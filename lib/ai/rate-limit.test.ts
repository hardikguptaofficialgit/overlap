import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRateLimiter } from "@/lib/rate-limit";
import { type AiRateLimiterLike, checkAiRateLimit } from "./rate-limit";

function makeAsyncLimiter(maxRequests: number, windowMs = 600_000): AiRateLimiterLike {
  const inner = createRateLimiter({ windowMs, maxRequests });
  return {
    async check(key: string, now?: number) {
      return inner.check(key, now);
    },
  };
}

describe("lib/ai/rate-limit", () => {
  it("returns null while under the per-user limit and 429 friendly JSON after limit", async () => {
    const limiter = makeAsyncLimiter(3);

    assert.equal(await checkAiRateLimit("user-a", "AI summary requests", limiter), null);
    assert.equal(await checkAiRateLimit("user-a", "AI summary requests", limiter), null);
    assert.equal(await checkAiRateLimit("user-a", "AI summary requests", limiter), null);

    const blocked = await checkAiRateLimit("user-a", "AI summary requests", limiter);
    assert.ok(blocked instanceof Response);
    assert.equal(blocked.status, 429);

    const retryAfter = Number(blocked.headers.get("Retry-After"));
    assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1);

    const json = (await blocked.json()) as {
      error?: { code?: string; message?: string };
    };
    assert.equal(json.error?.code, "RATE_LIMITED");
    assert.match(json.error?.message ?? "", /Too many AI summary requests/i);

    // Other users remain unaffected
    assert.equal(await checkAiRateLimit("user-b", "AI summary requests", limiter), null);
  });
});
