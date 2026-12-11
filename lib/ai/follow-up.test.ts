import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import { buildRulesFollowUp, generateFollowUpWithAi } from "./follow-up";
import { GEMINI_API_URL, META_API_URL } from "./provider";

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

describe("lib/ai/follow-up", () => {
  it("generates grounded Day-3 follow-up via Gemini referencing original subject", async () => {
    const result = await generateFollowUpWithAi({
      day: 3,
      originalSubject: "IIT Roorkee + Razorpay",
      profile,
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        assert.equal(String(input), GEMINI_API_URL);
        return geminiOkResponse({
          subject: "Re: IIT Roorkee + Razorpay",
          sentences: [
            { text: "Hi Shashank," },
            {
              text: "Following up briefly on my note about IIT Roorkee and Razorpay.",
            },
            {
              text: "Would you have 10 minutes this week for a quick chat?",
            },
            { text: "Best, Rohan Kulkarni" },
          ],
        });
      },
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.day, 3);
    assert.equal(result.factCheck.allBacked, true);
    assert.ok(result.subject.includes("IIT Roorkee + Razorpay"));
  });

  it("drops ungrounded follow-up with hallucinated proper nouns and falls back to rules", async () => {
    const calls: string[] = [];
    const result = await generateFollowUpWithAi({
      day: 7,
      originalSubject: "IIT Roorkee + Razorpay",
      profile,
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === GEMINI_API_URL) {
          return geminiOkResponse({
            subject: "Re: IIT Roorkee + Razorpay",
            sentences: [
              { text: "Hi Shashank," },
              { text: "I also built payment rails at Stripe before." },
              { text: "Best, Rohan Kulkarni" },
            ],
          });
        }
        return metaOkResponse({
          subject: "Re: IIT Roorkee + Razorpay",
          sentences: [
            { text: "Hi Shashank," },
            { text: "Congrats on the Stanford hackathon win." },
            { text: "Best, Rohan Kulkarni" },
          ],
        });
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "rules");
    assert.equal(result.day, 7);
    assert.equal(result.factCheck.allBacked, true);
    assert.equal(result.body.includes("Stripe"), false);
    assert.equal(result.body.includes("Stanford"), false);
  });

  it("falls back Gemini 500 -> Meta ok, and both 500 -> rules for Day 3 and Day 7", async () => {
    const calls1: string[] = [];
    const metaResult = await generateFollowUpWithAi({
      day: 3,
      originalSubject: "Razorpay note",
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
          subject: "Re: Razorpay note",
          sentences: [
            { text: "Hi Shashank," },
            { text: "Just nudging on my earlier Razorpay note." },
            { text: "Open to a 10-minute chat this week?" },
            { text: "Best, Rohan Kulkarni" },
          ],
        });
      },
    });

    assert.deepEqual(calls1, [GEMINI_API_URL, META_API_URL]);
    assert.equal(metaResult.engine, "meta");
    assert.equal(metaResult.factCheck.allBacked, true);

    const calls2: string[] = [];
    const rulesDay7 = await generateFollowUpWithAi({
      day: 7,
      originalSubject: "Razorpay note",
      profile,
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        calls2.push(String(input));
        return new Response("err", { status: 500 });
      },
    });

    assert.deepEqual(calls2, [GEMINI_API_URL, META_API_URL]);
    assert.equal(rulesDay7.engine, "rules");
    assert.equal(rulesDay7.day, 7);
    assert.equal(rulesDay7.factCheck.allBacked, true);
    assert.equal(
      rulesDay7.body,
      buildRulesFollowUp({
        day: 7,
        originalSubject: "Razorpay note",
        profile,
        facts,
        person,
        company,
      }).body
    );
  });
});
