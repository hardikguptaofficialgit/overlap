import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import { buildAllowedFacts } from "./facts";
import { factCheckDraft } from "./factcheck";

const sampleCompany: Company = {
  id: "razorpay",
  name: "Razorpay",
  website: "https://razorpay.com",
  city: "Bengaluru",
  sector: "Fintech",
  stage: "Late Stage",
  foundedYear: 2014,
  oneLiner:
    "Full-stack payments, banking, and payroll infrastructure for Indian businesses.",
  whyWanted: "Payments engineering.",
  source: "https://razorpay.com",
  sources: ["https://razorpay.com"],
  verifiedAt: "2026-12-06",
};

const samplePerson: Person = {
  id: "harshil-mathur",
  companyId: "razorpay",
  name: "Harshil Mathur",
  role: "Co-founder & CEO",
  location: "Bengaluru",
  education: [{ school: "IIT Roorkee", degree: "B.Tech" }],
  experience: [{ company: "Schlumberger", title: "Wireline Field Engineer" }],
  interests: ["Developer tools"],
  publicLinks: ["https://razorpay.com"],
  email: null,
  emailConfidence: "unknown",
  emailSource: null,
  verified: false,
};

const sampleProfile: Profile = {
  id: "u1",
  userId: "u1",
  name: "Rohan Kulkarni",
  email: "rohan@example.com",
  headline: "IIT Bombay · TypeScript",
  summary: "",
  skills: ["TypeScript", "PostgreSQL"],
  targetSectors: ["Fintech"],
  targetCities: ["Mumbai", "Bengaluru"],
  proofOfWork: "Built idempotent webhook retry queues in TypeScript.",
  cvFileName: null,
  updatedAt: "2026-12-05T00:00:00.000Z",
};

const sampleFacts: Fact[] = [
  {
    id: "f-edu",
    userId: "u1",
    personId: null,
    companyId: null,
    label: "education",
    value: "IIT Bombay",
    source: "cv",
    verified: true,
    createdAt: "2026-12-05T00:00:00.000Z",
  },
  {
    id: "f-ts",
    userId: "u1",
    personId: null,
    companyId: null,
    label: "skill",
    value: "TypeScript",
    source: "cv",
    verified: true,
    createdAt: "2026-12-05T00:00:00.000Z",
  },
  {
    id: "f-pg",
    userId: "u1",
    personId: null,
    companyId: null,
    label: "skill",
    value: "PostgreSQL",
    source: "cv",
    verified: true,
    createdAt: "2026-12-05T00:00:00.000Z",
  },
  {
    id: "f-city",
    userId: "u1",
    personId: null,
    companyId: null,
    label: "location",
    value: "Mumbai",
    source: "answer",
    verified: true,
    createdAt: "2026-12-05T00:00:00.000Z",
  },
];

describe("factCheckDraft", () => {
  const allowedFacts = buildAllowedFacts({
    profile: sampleProfile,
    facts: sampleFacts,
    person: samplePerson,
    company: sampleCompany,
  });

  it("flags an invented company in user-edited text", () => {
    const result = factCheckDraft({
      body: "Hi Harshil,\n\nI worked at Google before college.\n\nWould you be open to a quick chat?",
      allowedFacts,
    });

    assert.equal(result.unsupportedCount, 1);
    assert.equal(result.allBacked, false);
    const flagged = result.sentences.find((s) => s.status === "unsupported");
    assert.ok(flagged);
    assert.ok(flagged.offendingPhrases.includes("Google"));
  });

  it("passes an edited-in true skill from the user's profile", () => {
    const result = factCheckDraft({
      body: "Hi Harshil,\n\nI ship production APIs using TypeScript and PostgreSQL.",
      allowedFacts,
    });

    assert.equal(result.unsupportedCount, 0);
    assert.equal(result.allBacked, true);
    const skillSentence = result.sentences[1];
    assert.equal(skillSentence?.status, "supported");
    assert.ok(skillSentence?.factIds.includes("user-fact-f-ts"));
    assert.ok(skillSentence?.factIds.includes("user-fact-f-pg"));
  });

  it("marks greetings and sign-offs as neutral", () => {
    const result = factCheckDraft({
      body: "Hi Harshil,\n\nWould you be open to a quick 10-minute chat this week?\n\nBest, Rohan",
      allowedFacts,
    });

    assert.equal(result.allBacked, true);
    assert.equal(result.sentences[0]?.status, "neutral");
    assert.equal(result.sentences[1]?.status, "neutral");
    assert.equal(result.sentences[2]?.status, "neutral");
  });

  it("supports alias-aware education and city checks (IITB, Bangalore)", () => {
    const result = factCheckDraft({
      body: "I studied at IITB and have been following teams in Bangalore.",
      allowedFacts,
    });

    assert.equal(result.allBacked, true);
    assert.equal(result.sentences[0]?.status, "supported");
  });

  it("flags unbacked skills, years, and metrics", () => {
    const result = factCheckDraft({
      body: "I built Rust services at Stripe in 2019 handling 900k users.",
      allowedFacts,
    });

    assert.equal(result.allBacked, false);
    assert.equal(result.unsupportedCount, 1);
    const offending = result.sentences[0]?.offendingPhrases ?? [];
    assert.ok(offending.includes("Rust"));
    assert.ok(offending.includes("Stripe"));
    assert.ok(offending.includes("2019"));
    assert.ok(offending.includes("900k"));
  });

  it("retains interest factIds on user-edited sentences and flags placeholder Candidate sign-off", () => {
    const withInterest = buildAllowedFacts({
      profile: sampleProfile,
      facts: [
        ...sampleFacts,
        {
          id: "f-interest-ai",
          userId: "u1",
          personId: null,
          companyId: null,
          label: "interest",
          value: "AI agents",
          source: "answer",
          verified: true,
          createdAt: "2026-12-05T00:00:00.000Z",
        },
      ],
      person: samplePerson,
      company: sampleCompany,
    });

    const res = factCheckDraft({
      body: "I focus on AI agents at Razorpay.",
      allowedFacts: withInterest,
    });
    assert.equal(res.allBacked, true);
    assert.ok(res.sentences[0]?.factIds.includes("user-fact-f-interest-ai"));

    const candidateSignOff = factCheckDraft({
      body: "Hi Harshil,\n\nBest regards, Candidate",
      allowedFacts: withInterest,
    });
    assert.equal(candidateSignOff.allBacked, false);
  });
});
