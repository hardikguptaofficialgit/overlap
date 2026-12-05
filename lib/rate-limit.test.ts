import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("enforces sliding window limits per key and recovers after window elapses", () => {
    const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 2 });

    assert.equal(limiter.check("u1:parse-cv", 100).allowed, true);
    assert.equal(limiter.check("u1:parse-cv", 200).allowed, true);

    const blocked = limiter.check("u1:parse-cv", 300);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.retryAfterSeconds >= 1);

    // Separate key stays independent
    assert.equal(limiter.check("u2:parse-cv", 300).allowed, true);

    // After first request expires (> 1100ms), a new request succeeds
    assert.equal(limiter.check("u1:parse-cv", 1200).allowed, true);
  });
});
