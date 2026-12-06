import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company } from "./types";
import {
  buildWhyNowSignals,
  computeFreshnessLabel,
  hasHiringSignal,
  hasRecentFunding,
} from "./whynow";

const NOW = new Date("2026-12-05T00:00:00.000Z");

function makeCompany(signals?: Company["signals"]): Company {
  return {
    id: "test-co",
    name: "Test Co",
    website: "https://example.com",
    city: "Bengaluru",
    sector: "Fintech",
    stage: "Series B",
    foundedYear: 2021,
    oneLiner: "Test one-liner",
    whyWanted: "Test why wanted",
    source: "https://example.com",
    sources: ["https://example.com"],
    verifiedAt: "2026-12-06",
    signals,
  };
}

describe("lib/whynow", () => {
  it("returns empty list when company has no signals (no filler)", () => {
    const empty = makeCompany(undefined);
    assert.deepEqual(buildWhyNowSignals(empty, NOW), []);
    assert.equal(hasHiringSignal(empty), false);
    assert.equal(hasRecentFunding(empty, NOW), false);
  });

  it("formats up to 3 plain-language Why now lines with sources and freshness", () => {
    const company = makeCompany({
      funding: {
        round: "Series B",
        amount: "$24M",
        date: "2026-08",
        source: "https://example.com/funding",
      },
      news: {
        title: "Launched developer sandbox API",
        date: "2025-05",
        source: "https://example.com/news",
      },
      hiring: {
        roles: ["Backend Engineering", "Product", "Design", "Security"],
        source: "https://example.com/careers",
      },
    });

    const items = buildWhyNowSignals(company, NOW);
    assert.equal(items.length, 3);
    assert.equal(items[0]?.kind, "funding");
    assert.equal(items[0]?.text, "Raised Series B ($24M) in Aug 2026");
    assert.equal(items[0]?.freshness, "Recent");
    assert.equal(items[0]?.source, "https://example.com/funding");

    assert.equal(items[1]?.kind, "news");
    assert.equal(items[1]?.text, "Launched developer sandbox API (May 2025)");
    assert.equal(items[1]?.freshness, "Past 2 yrs");

    assert.equal(items[2]?.kind, "hiring");
    assert.equal(
      items[2]?.text,
      "Careers page lists Backend Engineering, Product, and Design roles"
    );
    assert.equal(items[2]?.freshness, "Careers page");
  });

  it("omits amount gracefully when not provided and detects recent funding window", () => {
    const recent = makeCompany({
      funding: {
        round: "Series A",
        date: "2025-07",
        source: "https://example.com",
      },
    });
    const older = makeCompany({
      funding: {
        round: "Series B",
        date: "2022-06",
        source: "https://example.com",
      },
    });

    const recentLines = buildWhyNowSignals(recent, NOW);
    assert.equal(recentLines[0]?.text, "Raised Series A in Jul 2025");
    assert.equal(hasRecentFunding(recent, NOW, 24), true);

    assert.equal(computeFreshnessLabel("2022-06", NOW), "2022");
    assert.equal(hasRecentFunding(older, NOW, 24), false);
  });
});
