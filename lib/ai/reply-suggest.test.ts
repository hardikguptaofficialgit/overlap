import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import { GEMINI_API_URL, META_API_URL } from "./provider";
import {
  buildReplyAllowedFacts,
  buildRulesReplySuggestion,
  suggestReplyWithAi,
} from "./reply-suggest";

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

describe("lib/ai/reply-suggest", () => {
  it("grounds reply suggestions on both allowedFacts and founder replyText", async () => {
    const replyText =
      "Thanks for reaching out. Can you send your GitHub and let me know if Tuesday works?";
    const allowed = buildReplyAllowedFacts({
      profile,
      facts,
      person,
      company,
      replyText,
    });
    assert.ok(allowed.some((f) => f.source === "Founder reply"));

    const result = await suggestReplyWithAi({
      replyText,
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
              text: "Thanks for replying on Razorpay, Tuesday works well for me.",
            },
            {
              text: "I can also share my GitHub repo on TypeScript webhook queues ahead of the call.",
            },
            { text: "Best, Rohan Kulkarni" },
          ],
        });
      },
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.factCheck.allBacked, true);
    assert.ok(result.body.includes("Tuesday"));
  });

  it("drops ungrounded proper nouns not in allowedFacts or replyText and falls back to rules", async () => {
    const calls: string[] = [];
    const replyText = "Sure, send over your resume.";

    const result = await suggestReplyWithAi({
      replyText,
      originalSubject: "Razorpay note",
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
            subject: "Re: Razorpay note",
            sentences: [
              { text: "Hi Shashank," },
              { text: "I also built ML pipelines at Goldman Sachs." },
              { text: "Best, Rohan Kulkarni" },
            ],
          });
        }
        return metaOkResponse({
          subject: "Re: Razorpay note",
          sentences: [
            { text: "Hi Shashank," },
            { text: "Happy to meet at Stanford next week." },
            { text: "Best, Rohan Kulkarni" },
          ],
        });
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "rules");
    assert.equal(result.factCheck.allBacked, true);
    assert.equal(result.body.includes("Goldman Sachs"), false);
    assert.equal(result.body.includes("Stanford"), false);
  });

  it("falls back Gemini 500 -> Meta ok, and both 500 -> rules with intent-aware reply", async () => {
    const calls1: string[] = [];
    const metaRes = await suggestReplyWithAi({
      replyText: "Let's chat next week.",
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
            {
              text: "Thanks for replying on Razorpay, happy to chat next week.",
            },
            { text: "Best, Rohan Kulkarni" },
          ],
        });
      },
    });

    assert.deepEqual(calls1, [GEMINI_API_URL, META_API_URL]);
    assert.equal(metaRes.engine, "meta");
    assert.equal(metaRes.factCheck.allBacked, true);

    const calls2: string[] = [];
    const rulesRes = await suggestReplyWithAi({
      replyText: "Can you share a calendar slot for a call?",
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
    assert.equal(rulesRes.engine, "rules");
    assert.equal(rulesRes.factCheck.allBacked, true);
    assert.equal(
      rulesRes.body,
      buildRulesReplySuggestion({
        replyText: "Can you share a calendar slot for a call?",
        originalSubject: "Razorpay note",
        profile,
        facts,
        person,
        company,
      }).body
    );
  });

  it("rules fallback acknowledges a generic question in the founder reply", () => {
    const res = buildRulesReplySuggestion({
      replyText: "Interesting background — what stack did you use for the retry queues?",
      originalSubject: "Razorpay note",
      profile,
      facts,
      person,
      company,
    });
    assert.equal(res.factCheck.allBacked, true);
    assert.ok(res.body.toLowerCase().includes("happy to share more about that"));
  });

  it("rejects bare Hello or Candidate sign-off from LLM and greets founder by first name using sessionUserName or omitting name", async () => {
    const res = await suggestReplyWithAi({
      replyText: "Let's chat next week.",
      originalSubject: "Razorpay note",
      profile: null,
      sessionUserName: "Neha Gupta",
      facts,
      person,
      company,
      apiKey: "gemini-key",
      metaApiKey: null,
      fetchFn: async () =>
        geminiOkResponse({
          subject: "Re: Razorpay note",
          sentences: [
            { text: "Hello," },
            { text: "Thanks for replying on Razorpay, happy to chat next week." },
            { text: "Best regards, Candidate" },
          ],
        }),
    });

    assert.equal(res.engine, "rules");
    assert.ok(res.body.startsWith("Hi Shashank,"));
    assert.ok(res.body.includes("Best, Neha Gupta"));
    assert.equal(res.body.includes("Candidate"), false);

    const noName = buildRulesReplySuggestion({
      replyText: "Let's chat next week.",
      originalSubject: "Razorpay note",
      profile: null,
      sessionUserName: null,
      facts,
      person,
      company,
    });
    assert.ok(noName.body.startsWith("Hi Shashank,"));
    assert.ok(noName.body.endsWith("Best regards"));
    assert.equal(noName.body.includes("Candidate"), false);
  });

  it("rules fallback (no AI keys) addresses founder message keywords/questions and emits only valid factIds in reply", async () => {
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevMeta = process.env.META_LLAMA_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.META_LLAMA_API_KEY;

    try {
      const richFacts: Fact[] = [
        ...facts,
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

      // 1. Question about stack and retry queues
      const qRes = await suggestReplyWithAi({
        replyText:
          "Interesting background — what stack did you use for the retry queues?",
        originalSubject: "Razorpay note",
        profile,
        facts: richFacts,
        person,
        company,
      });
      assert.equal(qRes.engine, "rules");
      assert.equal(qRes.factCheck.allBacked, true);
      assert.ok(qRes.body.toLowerCase().includes("retry queues"));
      assert.ok(qRes.body.includes("TypeScript"));

      // 2. Request for GitHub + Tuesday call
      const callRes = await suggestReplyWithAi({
        replyText:
          "Thanks for reaching out. Can you send your GitHub and let me know if Tuesday works?",
        originalSubject: "Razorpay note",
        profile,
        facts: richFacts,
        person,
        company,
      });
      assert.equal(callRes.engine, "rules");
      assert.equal(callRes.factCheck.allBacked, true);
      assert.ok(callRes.body.includes("GitHub"));
      assert.ok(callRes.body.includes("Tuesday"));

      // 3. Question about Bengaluru internship / location
      const locRes = await suggestReplyWithAi({
        replyText:
          "Are you open to an internship based in Bengaluru starting next month?",
        originalSubject: "Razorpay note",
        profile,
        facts: richFacts,
        person,
        company,
      });
      assert.equal(locRes.engine, "rules");
      assert.equal(locRes.factCheck.allBacked, true);
      assert.ok(locRes.body.toLowerCase().includes("internship"));
      assert.ok(locRes.body.includes("Bengaluru"));

      // Verify every emitted factId across all results is valid and present in body
      for (const res of [qRes, callRes, locRes]) {
        const factMap = new Map(res.allowedFacts.map((f) => [f.id, f]));
        const lowerBody = res.body.toLowerCase();
        for (const s of res.factCheck.sentences) {
          for (const fid of s.factIds) {
            const fact = factMap.get(fid);
            assert.ok(fact, `factId ${fid} must be in allowedFacts`);
            const lowerVal = fact.value.toLowerCase();
            assert.ok(
              lowerBody.includes(lowerVal) ||
                lowerVal
                  .split(/[^a-z0-9]+/)
                  .some((tok) => tok.length >= 3 && lowerBody.includes(tok)),
              `Emitted fact "${fact.value}" (${fid}) must be present in reply body`
            );
          }
        }
      }
    } finally {
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      if (prevMeta !== undefined) process.env.META_LLAMA_API_KEY = prevMeta;
    }
  });
});
