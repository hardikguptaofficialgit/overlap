import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { Company, Person } from "@/lib/types";
import {
  clearDnsCache,
  computeEmailConfidence,
  extractWebsiteDomain,
  type DnsResolver,
} from "./confidence";
import { getEmailCostSummary } from "./cost";

const baseCompany: Company = {
  id: "razorpay",
  name: "Razorpay",
  website: "https://www.razorpay.com/about",
  city: "Bengaluru",
  sector: "Fintech",
  stage: "Late Stage",
  foundedYear: 2014,
  oneLiner: "Payments infrastructure.",
  whyWanted: "Scale.",
  source: "https://razorpay.com",
  sources: ["https://razorpay.com"],
  verifiedAt: "2026-12-06",
};

const basePerson: Person = {
  id: "harshil-mathur",
  companyId: "razorpay",
  name: "Harshil Mathur",
  role: "Co-founder & CEO",
  location: "Bengaluru",
  education: [],
  experience: [],
  interests: [],
  publicLinks: [],
  email: null,
  emailConfidence: "unknown",
  emailSource: null,
  verified: false,
};

describe("lib/email/confidence & cost", () => {
  beforeEach(() => {
    clearDnsCache();
  });

  it("extracts normalized domain from company website", () => {
    assert.equal(extractWebsiteDomain("https://www.razorpay.com/about"), "razorpay.com");
    assert.equal(extractWebsiteDomain("http://zepto.co.in"), "zepto.co.in");
    assert.equal(extractWebsiteDomain("invalid"), null);
  });

  it("scores MX-backed patterns (0-100), sets labels, and never mutates person.email", async () => {
    let mxCalls = 0;
    const resolver: DnsResolver = {
      resolveMx: async () => {
        mxCalls += 1;
        return [{ exchange: "aspmx.l.google.com.", priority: 1 }];
      },
      resolve4: async () => [],
    };

    const result = await computeEmailConfidence({
      person: basePerson,
      company: baseCompany,
      resolver,
      now: 1_000_000,
    });

    assert.equal(mxCalls, 1);
    assert.equal(result.domain, "razorpay.com");
    assert.equal(result.mxStatus, "mx");
    assert.equal(result.mxFactor, 1.0);
    assert.equal(result.score, 85);
    assert.equal(result.label, "High");
    assert.equal(result.cached, false);
    assert.ok(result.reason.includes("catch-all unknown without SMTP"));
    assert.ok(result.limits.toLowerCase().includes("catch-all"));
    assert.equal(basePerson.email, null);

    assert.deepEqual(
      result.candidates.map((c) => [c.pattern, c.email, c.score, c.label, c.emailConfidence]),
      [
        ["first.last", "harshil.mathur@razorpay.com", 85, "High", "pattern"],
        ["first", "harshil@razorpay.com", 75, "High", "pattern"],
        ["firstlast", "harshilmathur@razorpay.com", 65, "Medium", "pattern"],
        ["f.last", "h.mathur@razorpay.com", 60, "Medium", "pattern"],
        ["founders@", "founders@razorpay.com", 50, "Medium", "pattern"],
        ["hello@", "hello@razorpay.com", 35, "Low", "pattern"],
      ]
    );

    // 10-minute cache hit avoids second DNS call; forceRefresh bypasses cache
    const cached = await computeEmailConfidence({
      person: basePerson,
      company: baseCompany,
      resolver,
      now: 1_000_000 + 60_000,
    });
    assert.equal(mxCalls, 1);
    assert.equal(cached.cached, true);

    const refreshed = await computeEmailConfidence({
      person: basePerson,
      company: baseCompany,
      resolver,
      forceRefresh: true,
      now: 1_000_000 + 60_000,
    });
    assert.equal(mxCalls, 2);
    assert.equal(refreshed.cached, false);
  });

  it("falls back to A record (mxFactor 0.4 -> Low) when no MX exists", async () => {
    const resolver: DnsResolver = {
      resolveMx: async () => [],
      resolve4: async () => ["104.21.1.1"],
    };

    const result = await computeEmailConfidence({
      person: basePerson,
      company: baseCompany,
      resolver,
    });

    assert.equal(result.mxStatus, "a_only");
    assert.equal(result.mxFactor, 0.4);
    assert.equal(result.score, 34); // Math.round(85 * 0.4)
    assert.equal(result.label, "Low");
    assert.ok(result.reason.includes("A record fallback"));
  });

  it("returns None (score 0) when neither MX nor A record exists or DNS times out", async () => {
    const noRecordsResolver: DnsResolver = {
      resolveMx: async () => [{ exchange: ".", priority: 0 }], // RFC 7505 null MX
      resolve4: async () => {
        throw new Error("ENOTFOUND");
      },
    };

    const noneRes = await computeEmailConfidence({
      person: basePerson,
      company: baseCompany,
      resolver: noRecordsResolver,
    });
    assert.equal(noneRes.mxStatus, "none");
    assert.equal(noneRes.mxFactor, 0);
    assert.equal(noneRes.score, 0);
    assert.equal(noneRes.label, "None");

    clearDnsCache();
    const slowResolver: DnsResolver = {
      resolveMx: () => new Promise(() => {}),
      resolve4: () => new Promise(() => {}),
    };
    const timeoutRes = await computeEmailConfidence({
      person: basePerson,
      company: baseCompany,
      resolver: slowResolver,
      timeoutMs: 15,
    });
    assert.equal(timeoutRes.timedOut, true);
    assert.equal(timeoutRes.mxStatus, "none");
    assert.equal(timeoutRes.score, 0);
    assert.equal(timeoutRes.label, "None");
  });

  it("provides honest costPer1k constants", () => {
    const cost = getEmailCostSummary();
    assert.equal(cost.thisCheckUsd, 0);
    assert.equal(cost.thisCheckLabel, "this check: $0, scaled by method");
    assert.equal(cost.methods.length, 3);
  });
});
