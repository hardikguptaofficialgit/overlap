import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DoNotContactEntry } from "@/lib/types";
import { isRecipientBlockedByDnc, normalizeDncEntry } from "./dnc";

describe("lib/email/dnc", () => {
  it("normalizes exact emails and @domains and rejects invalid entries", () => {
    assert.deepEqual(normalizeDncEntry(" Founder@Razorpay.COM "), {
      entry: "founder@razorpay.com",
      kind: "email",
    });
    assert.deepEqual(normalizeDncEntry("@Razorpay.com"), {
      entry: "@razorpay.com",
      kind: "domain",
    });
    assert.deepEqual(normalizeDncEntry("razorpay.com"), {
      entry: "@razorpay.com",
      kind: "domain",
    });
    assert.equal(normalizeDncEntry("invalid"), null);
    assert.equal(normalizeDncEntry("@bad domain.com"), null);
  });

  it("matches exact email and @domain entries case-insensitively", () => {
    const entries: DoNotContactEntry[] = [
      {
        id: "1",
        userId: "u1",
        entry: "skip@acme.com",
        kind: "email",
        createdAt: "2026-12-11T00:00:00.000Z",
      },
      {
        id: "2",
        userId: "u1",
        entry: "@blocked.in",
        kind: "domain",
        createdAt: "2026-12-11T00:00:00.000Z",
      },
    ];

    assert.equal(
      isRecipientBlockedByDnc("SKIP@ACME.COM", entries)?.id,
      "1"
    );
    assert.equal(
      isRecipientBlockedByDnc("anyone@blocked.in", entries)?.id,
      "2"
    );
    assert.equal(
      isRecipientBlockedByDnc("ok@notblocked.in", entries),
      null
    );
  });
});
