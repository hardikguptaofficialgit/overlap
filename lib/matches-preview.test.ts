import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMatchPreview, matchesPreferredStage } from "./matches-preview";
import type { PersonWithCompanyInput } from "./match";

const PEOPLE: PersonWithCompanyInput[] = [
  {
    company: {
      id: "c-late",
      name: "Razorpay",
      website: "https://razorpay.com",
      city: "Bengaluru",
      sector: "Fintech",
      stage: "Late Stage",
      foundedYear: 2014,
      oneLiner: "Payments infrastructure",
      whyWanted: "Scale",
      source: "https://razorpay.com",
      sources: ["https://razorpay.com"],
      verifiedAt: "2026-12-06",
    },
    person: {
      id: "p-late",
      companyId: "c-late",
      name: "Harshil Mathur",
      role: "Co-founder & CEO",
      location: "Bengaluru",
      education: [{ school: "IIT Roorkee" }],
      experience: [],
      interests: ["Payments"],
      publicLinks: ["https://razorpay.com"],
      email: null,
      emailConfidence: "unknown",
      emailSource: null,
      verified: true,
    },
  },
  {
    company: {
      id: "c-early",
      name: "EarlyFin",
      website: "https://earlyfin.in",
      city: "Bengaluru",
      sector: "Fintech",
      stage: "Seed",
      foundedYear: 2025,
      oneLiner: "Seed fintech infra",
      whyWanted: "Early engineering",
      source: "https://earlyfin.in",
      sources: ["https://earlyfin.in"],
      verifiedAt: "2026-12-06",
    },
    person: {
      id: "p-early",
      companyId: "c-early",
      name: "Ananya Rao",
      role: "Co-founder",
      location: "Bengaluru",
      education: [{ school: "IIT Roorkee" }],
      experience: [],
      interests: ["Payments"],
      publicLinks: ["https://earlyfin.in"],
      email: null,
      emailConfidence: "unknown",
      emailSource: null,
      verified: true,
    },
  },
  {
    company: {
      id: "c-ai-1",
      name: "PromptLabs",
      website: "https://promptlabs.in",
      city: "Mumbai",
      sector: "AI",
      stage: "Series A",
      foundedYear: 2024,
      oneLiner: "AI agents",
      whyWanted: "LLMs",
      source: "https://promptlabs.in",
      sources: ["https://promptlabs.in"],
      verifiedAt: "2026-12-06",
    },
    person: {
      id: "p-ai-1",
      companyId: "c-ai-1",
      name: "Vikram Sen",
      role: "Founder",
      location: "Mumbai",
      education: [{ school: "IIT Bombay" }],
      experience: [{ company: "Razorpay", title: "PM" }],
      interests: ["LLMs"],
      publicLinks: ["https://promptlabs.in"],
      email: null,
      emailConfidence: "unknown",
      emailSource: null,
      verified: true,
    },
  },
  {
    company: {
      id: "c-ai-2",
      name: "InfraFlow",
      website: "https://infraflow.in",
      city: "Mumbai",
      sector: "Infra",
      stage: "Series B",
      foundedYear: 2022,
      oneLiner: "Cloud infra",
      whyWanted: "Systems",
      source: "https://infraflow.in",
      sources: ["https://infraflow.in"],
      verifiedAt: "2026-12-06",
    },
    person: {
      id: "p-ai-2",
      companyId: "c-ai-2",
      name: "Neha Gupta",
      role: "CTO",
      location: "Mumbai",
      education: [{ school: "BITS Pilani" }],
      experience: [],
      interests: ["Kubernetes"],
      publicLinks: ["https://infraflow.in"],
      email: null,
      emailConfidence: "unknown",
      emailSource: null,
      verified: true,
    },
  },
];

describe("buildMatchPreview", () => {
  it("returns empty matches when no facts or target sectors are provided", () => {
    const res = buildMatchPreview({ facts: [], targetSectors: [] }, PEOPLE);
    assert.equal(res.totalMatches, 0);
    assert.deepEqual(res.matches, []);
  });

  it("caps preview at top 3 matches and top 2 overlap chips per match", () => {
    const res = buildMatchPreview(
      {
        facts: [
          { kind: "education", value: "IIT Roorkee", source: "cv" },
          { kind: "location", value: "Bengaluru", source: "cv" },
          { kind: "skill", value: "LLMs", source: "cv" },
          { kind: "location", value: "Mumbai", source: "answer" },
        ],
        targetSectors: ["Fintech", "AI"],
      },
      PEOPLE
    );

    assert.equal(res.totalMatches, 4);
    assert.equal(res.matches.length, 3);
    assert.ok(res.matches.every((m) => m.chips.length <= 2 && m.chips.length > 0));
    assert.ok(res.matches[0].score >= res.matches[1].score);
  });

  it("uses workMode city (ignoring Remote) and prefers matching stage on ties", () => {
    const res = buildMatchPreview(
      {
        facts: [{ kind: "education", value: "IIT Roorkee", source: "cv" }],
        preferredStage: "early",
        workMode: "Bengaluru",
      },
      PEOPLE
    );

    assert.equal(res.matches[0]?.companyName, "EarlyFin");
    assert.equal(res.matches[0]?.chips.length, 2);

    const remoteRes = buildMatchPreview(
      {
        facts: [{ kind: "education", value: "BITS Pilani", source: "cv" }],
        workMode: "Remote",
      },
      PEOPLE
    );
    assert.equal(remoteRes.matches.length, 1);
    assert.equal(
      remoteRes.matches[0]?.chips.some((c) => c.kind === "location"),
      false
    );
  });

  it("matches stage buckets accurately", () => {
    assert.equal(matchesPreferredStage("Seed", "early"), true);
    assert.equal(matchesPreferredStage("Series A", "early"), true);
    assert.equal(matchesPreferredStage("Series B", "growth"), true);
    assert.equal(matchesPreferredStage("Late Stage", "late"), true);
    assert.equal(matchesPreferredStage("Seed", "late"), false);
  });
});
