import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import { GEMINI_API_URL, META_API_URL } from "./provider";
import { MAX_SUBJECT_LENGTH, suggestSubjectsWithAi } from "./subjects";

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

const profile: Profile = {
  id: "u1",
  userId: "u1",
  name: "Rohan Kulkarni",
  email: "rohan@example.com",
  headline: "IIT Roorkee · TypeScript",
  summary: "",
  skills: ["TypeScript", "PostgreSQL"],
  targetSectors: ["Fintech"],
  targetCities: ["Bengaluru"],
  proofOfWork: "Built idempotent webhook retry queues in TypeScript.",
  cvFileName: null,
  updatedAt: "2026-12-05T00:00:00.000Z",
};

const facts: Fact[] = [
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
];

function geminiOkResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
    { status: 200 }
  );
}

function metaOkResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify(payload) },
        },
      ],
    }),
    { status: 200 }
  );
}

describe("lib/ai/subjects", () => {
  it("returns 3 grounded subjects <= 60 chars from Gemini", async () => {
    const result = await suggestSubjectsWithAi({
      profile,
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        assert.equal(String(input), GEMINI_API_URL);
        return geminiOkResponse({
          subjects: [
            "IIT Roorkee + Razorpay note",
            "Quick 10-min Fintech chat, Shashank?",
            "TypeScript webhook work for Razorpay",
          ],
        });
      },
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.subjects.length, 3);
    for (const s of result.subjects) {
      assert.ok(s.length <= MAX_SUBJECT_LENGTH, `Too long: ${s}`);
    }
  });

  it("drops ungrounded and >60-char subjects and tops up to 3 grounded subjects", async () => {
    const result = await suggestSubjectsWithAi({
      profile,
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: null,
      fetchFn: async () =>
        geminiOkResponse({
          subjects: [
            "IIT Roorkee + Razorpay",
            "Stanford alumni intro for Razorpay",
            "This subject line is deliberately far longer than sixty characters total",
          ],
        }),
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.subjects.length, 3);
    assert.equal(result.subjects[0], "IIT Roorkee + Razorpay");
    assert.equal(
      result.subjects.some((s) => s.includes("Stanford")),
      false
    );
    for (const s of result.subjects) {
      assert.ok(s.length <= MAX_SUBJECT_LENGTH, `Too long: ${s}`);
    }
  });

  it("falls back Gemini 500 -> Meta ok and rejects ungrounded Meta to rules", async () => {
    const calls1: string[] = [];
    const metaResult = await suggestSubjectsWithAi({
      profile,
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls1.push(url);
        if (url === GEMINI_API_URL) {
          return new Response("err", { status: 500 });
        }
        return metaOkResponse({
          subjects: [
            "Razorpay Fintech note",
            "IIT Roorkee note for Shashank",
            "Quick chat on Razorpay?",
          ],
        });
      },
    });

    assert.deepEqual(calls1, [GEMINI_API_URL, META_API_URL]);
    assert.equal(metaResult.engine, "meta");
    assert.equal(metaResult.subjects.length, 3);
    for (const s of metaResult.subjects) {
      assert.ok(s.length <= MAX_SUBJECT_LENGTH);
    }

    const calls2: string[] = [];
    const rulesResult = await suggestSubjectsWithAi({
      profile,
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls2.push(url);
        if (url === GEMINI_API_URL) {
          return new Response("err", { status: 500 });
        }
        return metaOkResponse({
          subjects: ["Harvard note for Stripe"],
        });
      },
    });

    assert.deepEqual(calls2, [GEMINI_API_URL, META_API_URL]);
    assert.equal(rulesResult.engine, "rules");
    assert.equal(rulesResult.subjects.length, 3);
    for (const s of rulesResult.subjects) {
      assert.ok(s.length <= MAX_SUBJECT_LENGTH);
    }
  });
});
