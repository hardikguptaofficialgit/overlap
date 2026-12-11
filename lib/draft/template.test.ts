import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company, DraftTone, Fact, Person, Profile } from "@/lib/types";
import { factCheckDraft } from "./factcheck";
import { buildAllowedFacts } from "./facts";
import { buildStrictLlmPrompt, generateDraftWithOptionalLlm } from "./llm";
import { generateTemplateDraft } from "./template";

const company: Company = {
  id: "razorpay",
  name: "Razorpay",
  website: "https://razorpay.com",
  city: "Bengaluru",
  sector: "Fintech",
  stage: "Late Stage",
  foundedYear: 2014,
  oneLiner:
    "Full-stack payments, banking, and payroll infrastructure for Indian businesses.",
  whyWanted: "Payments infrastructure engineering.",
  source: "https://razorpay.com",
  sources: ["https://razorpay.com"],
  verifiedAt: "2026-12-06",
};

const person: Person = {
  id: "shashank-kumar",
  companyId: "razorpay",
  name: "Shashank Kumar",
  role: "Co-founder & CTO",
  location: "Bengaluru",
  education: [{ school: "IIT Roorkee", degree: "B.Tech" }],
  experience: [{ company: "Microsoft", title: "Software Development Engineer" }],
  interests: ["Developer tools", "Distributed systems"],
  publicLinks: ["https://razorpay.com"],
  email: null,
  emailConfidence: "unknown",
  emailSource: null,
  verified: false,
};

const profileWithOverlap: Profile = {
  id: "u1",
  userId: "u1",
  name: "Rohan Kulkarni",
  email: "rohan@example.com",
  headline: "IIT Roorkee · Razorpay",
  summary: "",
  skills: ["TypeScript", "PostgreSQL"],
  targetSectors: ["Fintech"],
  targetCities: ["Bengaluru"],
  proofOfWork: "Built idempotent webhook retry queues in TypeScript.",
  cvFileName: null,
  updatedAt: "2026-12-05T00:00:00.000Z",
};

const overlapFacts: Fact[] = [
  {
    id: "f1",
    userId: "u1",
    personId: null,
    companyId: null,
    label: "education",
    value: "IIT Roorkee",
    source: "cv",
    verified: true,
    createdAt: "2026-12-05T00:00:00.000Z",
  },
  {
    id: "f2",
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
    id: "f3",
    userId: "u1",
    personId: null,
    companyId: null,
    label: "location",
    value: "Bengaluru",
    source: "answer",
    verified: true,
    createdAt: "2026-12-05T00:00:00.000Z",
  },
];

describe("generateTemplateDraft & generateDraftWithOptionalLlm", () => {
  it("generates all 3 tones with >=3 sentences, valid factIds, no cliches, and no em dashes", () => {
    const allowed = buildAllowedFacts({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
    });
    const allowedIds = new Set(allowed.map((f) => f.id));

    for (const tone of ["short", "warm", "bold"] as DraftTone[]) {
      const draft = generateTemplateDraft({
        profile: profileWithOverlap,
        facts: overlapFacts,
        person,
        company,
        tone,
        seed: 0,
        allowedFacts: allowed,
      });

      assert.ok(draft.subject.length > 0);
      assert.ok(draft.sentences.length >= 3, `${tone} must have >=3 sentences`);
      assert.equal(draft.body.includes("—"), false);
      assert.equal(draft.body.includes("–"), false);
      assert.equal(
        /hope this email finds you well/i.test(draft.body),
        false
      );

      for (const sentence of draft.sentences) {
        if (!sentence.neutral) {
          assert.ok(
            sentence.factIds.length > 0,
            `Non-neutral sentence must cite factIds: ${sentence.text}`
          );
          for (const id of sentence.factIds) {
            assert.ok(
              allowedIds.has(id),
              `Unknown factId ${id} in sentence: ${sentence.text}`
            );
          }
        }
      }

      const check = factCheckDraft({
        body: draft.body,
        allowedFacts: allowed,
        generatedSentences: draft.sentences,
      });
      assert.equal(
        check.allBacked,
        true,
        `Template tone ${tone} failed fact-check: ${JSON.stringify(check.sentences)}`
      );
    }
  });

  it("writes an honest sector-based note when there is zero overlap", () => {
    const emptyProfile: Profile = {
      id: "u2",
      userId: "u2",
      name: "Ananya Verma",
      email: null,
      headline: "",
      summary: "",
      skills: [],
      targetSectors: [],
      targetCities: [],
      proofOfWork: "",
      cvFileName: null,
      updatedAt: "2026-12-05T00:00:00.000Z",
    };

    const allowed = buildAllowedFacts({
      profile: emptyProfile,
      facts: [],
      person,
      company,
    });

    const draft = generateTemplateDraft({
      profile: emptyProfile,
      facts: [],
      person,
      company,
      tone: "warm",
      seed: 0,
      allowedFacts: allowed,
    });

    assert.ok(draft.body.includes("Fintech"));
    assert.equal(draft.body.includes("IIT Roorkee"), false);
    const check = factCheckDraft({
      body: draft.body,
      allowedFacts: allowed,
      generatedSentences: draft.sentences,
    });
    assert.equal(check.allBacked, true);
  });

  it("varies phrasing deterministically when seed increments", () => {
    const s0 = generateTemplateDraft({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
      tone: "short",
      seed: 0,
    });
    const s1 = generateTemplateDraft({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
      tone: "short",
      seed: 1,
    });

    assert.notEqual(s0.body, s1.body);
  });

  it("uses template engine when AI keys are unset and falls back silently on error/invalid output", async () => {
    const noKey = await generateDraftWithOptionalLlm({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
      tone: "short",
      apiKey: null,
      metaApiKey: null,
    });
    assert.equal(noKey.engine, "template");
    assert.equal(noKey.llmFallback, false);

    // Simulated 500 error from Gemini
    const serverError = await generateDraftWithOptionalLlm({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
      tone: "short",
      apiKey: "fake-key-for-test",
      metaApiKey: null,
      fetchFn: async () => new Response("error", { status: 500 }),
    });
    assert.equal(serverError.engine, "template");
    assert.equal(serverError.llmFallback, true);

    // Simulated invalid JSON / hallucinated factId from Gemini
    const badFactId = await generateDraftWithOptionalLlm({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
      tone: "short",
      apiKey: "fake-key-for-test",
      metaApiKey: null,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        subject: "Hi",
                        sentences: [
                          { text: "Hi Shashank,", factIds: [] },
                          { text: "I worked at Google.", factIds: ["fake-id"] },
                          { text: "Can we talk?", factIds: [] },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        ),
    });
    assert.equal(badFactId.engine, "template");
    assert.equal(badFactId.llmFallback, true);

    // Strict prompt only includes allowed facts (no private CV dump)
    const allowed = buildAllowedFacts({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
    });
    const prompt = buildStrictLlmPrompt(allowed, "short", 0);
    assert.ok(prompt.includes("ALLOWED_FACTS"));
    assert.equal(prompt.includes("rohan@example.com"), false);
  });

  it("generates a low-pressure follow-up referencing the first email and one fact only", () => {
    const allowed = buildAllowedFacts({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
    });
    const followUp = generateTemplateDraft({
      profile: profileWithOverlap,
      facts: overlapFacts,
      person,
      company,
      tone: "short",
      seed: 0,
      allowedFacts: allowed,
      isFollowUp: true,
      previousDraft: {
        subject: "Razorpay + IIT Roorkee",
        sentAt: "2026-12-01T00:00:00.000Z",
      },
    });

    assert.equal(followUp.subject, "Re: Razorpay + IIT Roorkee");
    assert.equal(followUp.sentences.length, 4);
    assert.ok(followUp.body.toLowerCase().includes("no pressure"));
    assert.ok(followUp.body.includes("IIT Roorkee"));

    const check = factCheckDraft({
      body: followUp.body,
      allowedFacts: allowed,
      generatedSentences: followUp.sentences,
    });
    assert.equal(check.allBacked, true);
  });

  it("uses profile name, else sessionUserName, else omits signature name (never Candidate)", () => {
    const withSession = generateTemplateDraft({
      profile: null,
      sessionUserName: "Aarav Mehta",
      facts: overlapFacts,
      person,
      company,
      tone: "warm",
      seed: 0,
    });
    assert.ok(withSession.body.includes("Aarav"));
    assert.equal(withSession.body.includes("Candidate"), false);

    const noName = generateTemplateDraft({
      profile: null,
      sessionUserName: null,
      facts: overlapFacts,
      person,
      company,
      tone: "warm",
      seed: 0,
    });
    assert.equal(noName.body.includes("Candidate"), false);
    assert.ok(/\n\n(?:Best|Thanks|Regards),$/.test(noName.body));
  });
});
