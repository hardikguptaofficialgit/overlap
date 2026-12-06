import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_CALLBACK_URL,
  resolveAuthRedirectUrl,
  sanitizeCallbackUrl,
} from "./callback";

describe("sanitizeCallbackUrl", () => {
  it("keeps safe relative paths with queries and hashes", () => {
    assert.equal(sanitizeCallbackUrl("/matches"), "/matches");
    assert.equal(sanitizeCallbackUrl("/"), "/");
    assert.equal(
      sanitizeCallbackUrl("/companies?stage=Seed&hiring=1"),
      "/companies?stage=Seed&hiring=1"
    );
    assert.equal(
      sanitizeCallbackUrl("/emails/draft-42#preview"),
      "/emails/draft-42#preview"
    );
  });

  it("defaults empty, missing, or non-string values to /matches", () => {
    assert.equal(sanitizeCallbackUrl(undefined), DEFAULT_CALLBACK_URL);
    assert.equal(sanitizeCallbackUrl(null), DEFAULT_CALLBACK_URL);
    assert.equal(sanitizeCallbackUrl(""), DEFAULT_CALLBACK_URL);
    assert.equal(sanitizeCallbackUrl("   "), DEFAULT_CALLBACK_URL);
  });

  it("rejects protocol-relative, backslash, scheme, and encoded tricks", () => {
    const unsafe = [
      "//evil.com",
      "///evil.com/matches",
      "/\\evil.com",
      "\\evil.com",
      "/%2f/evil.com",
      "/%2f%2fevil.com",
      "%2f%2fevil.com",
      "/%252f%252fevil.com",
      "/%5cevil.com",
      "https://evil.com/matches",
      "http://evil.com",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "/matches\r\nSet-Cookie: a=1",
      "/matches%0d%0aSet-Cookie: a=1",
      "/matches\u0000",
      "matches",
    ];

    for (const candidate of unsafe) {
      assert.equal(
        sanitizeCallbackUrl(candidate, "https://app.overlap.test"),
        DEFAULT_CALLBACK_URL,
        `Expected ${JSON.stringify(candidate)} to be rejected`
      );
    }
  });

  it("allows absolute URLs matching baseOrigin or AUTH_URL and strips origin", () => {
    assert.equal(
      sanitizeCallbackUrl(
        "https://app.overlap.test/emails/abc?tone=warm",
        "https://app.overlap.test"
      ),
      "/emails/abc?tone=warm"
    );

    const prevAuthUrl = process.env.AUTH_URL;
    try {
      process.env.AUTH_URL = "https://overlap.example.com";
      assert.equal(
        sanitizeCallbackUrl("https://overlap.example.com/track?filter=due"),
        "/track?filter=due"
      );
      assert.equal(
        sanitizeCallbackUrl("https://other.example.com/track"),
        DEFAULT_CALLBACK_URL
      );
      assert.equal(
        sanitizeCallbackUrl("https://overlap.example.com//evil.com"),
        DEFAULT_CALLBACK_URL
      );
    } finally {
      if (prevAuthUrl === undefined) {
        delete process.env.AUTH_URL;
      } else {
        process.env.AUTH_URL = prevAuthUrl;
      }
    }
  });

  it("resolveAuthRedirectUrl allows '/' and rejects external URLs", () => {
    const baseUrl = "https://overlap-proofr.vercel.app";
    assert.equal(
      resolveAuthRedirectUrl({ url: "/", baseUrl }),
      "https://overlap-proofr.vercel.app/"
    );
    assert.equal(
      resolveAuthRedirectUrl({
        url: "https://overlap-proofr.vercel.app/",
        baseUrl,
      }),
      "https://overlap-proofr.vercel.app/"
    );
    assert.equal(
      resolveAuthRedirectUrl({ url: "https://evil.com/phish", baseUrl }),
      "https://overlap-proofr.vercel.app/matches"
    );
    assert.equal(
      resolveAuthRedirectUrl({ url: "//evil.com", baseUrl }),
      "https://overlap-proofr.vercel.app/matches"
    );
  });
});
