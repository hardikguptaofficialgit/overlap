import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAllowedFacts } from "@/lib/draft/facts";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import { GEMINI_API_URL, META_API_URL } from "./provider";
import { rewriteSentenceWithAi } from "./rewrite";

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

const allowedFacts = buildAllowedFacts({ profile, facts, person, company });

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

describe("lib/ai/rewrite", () => {
  it("rewrites a sentence via Gemini when all claims remain grounded", async () => {
    const result = await rewriteSentenceWithAi({
      sentence:
        "I wanted to reach out and mention that I studied at IIT Roorkee and work with TypeScript.",
      mode: "shorter",
      allowedFacts,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        assert.equal(String(input), GEMINI_API_URL);
        return geminiOkResponse({
          rewritten: "I studied at IIT Roorkee and build with TypeScript.",
        });
      },
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.fallbackUsed, false);
    assert.equal(result.note, undefined);
    assert.equal(result.factCheck.allBacked, true);
    assert.equal(
      result.rewritten,
      "I studied at IIT Roorkee and build with TypeScript."
    );
  });

  it("drops rewrite adding unsupported claims and returns rules fallback with note", async () => {
    const calls: string[] = [];
    const original =
      "I wanted to reach out and share my TypeScript work with Razorpay.";

    const result = await rewriteSentenceWithAi({
      sentence: original,
      mode: "shorter",
      allowedFacts,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === GEMINI_API_URL) {
          return geminiOkResponse({
            rewritten: "I built Stripe billing flows in TypeScript for Razorpay.",
          });
        }
        return metaOkResponse({
          rewritten: "I scaled Razorpay to 50M users using Rust.",
        });
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "rules");
    assert.equal(result.fallbackUsed, true);
    assert.ok(result.note?.includes("unverified claims"));
    assert.equal(result.rewritten.includes("Stripe"), false);
    assert.equal(result.rewritten.includes("Rust"), false);
    assert.equal(result.factCheck.allBacked, true);
    assert.equal(result.rewritten, "Share my TypeScript work with Razorpay.");
  });

  it("rejects new unsupported claims even when original sentence had an unsupported claim", async () => {
    const result = await rewriteSentenceWithAi({
      sentence: "I previously interned at Stripe.",
      mode: "warmer",
      allowedFacts,
      apiKey: "gemini-key",
      metaApiKey: null,
      fetchFn: async () =>
        geminiOkResponse({
          rewritten: "I previously interned at Google.",
        }),
    });

    assert.equal(result.engine, "rules");
    assert.equal(result.fallbackUsed, true);
    assert.ok(result.note?.includes("unverified claims"));
    assert.equal(result.rewritten, "I previously interned at Stripe.");
  });

  it("falls back Gemini 500 -> Meta ok, and both 500 -> rules with note", async () => {
    const calls1: string[] = [];
    const metaResult = await rewriteSentenceWithAi({
      sentence: "I built idempotent webhook retry queues in TypeScript.",
      mode: "more specific",
      allowedFacts,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls1.push(url);
        if (url === GEMINI_API_URL) {
          return new Response("err", { status: 500 });
        }
        return metaOkResponse({
          rewritten:
            "At IIT Roorkee, I built idempotent webhook retry queues in TypeScript.",
        });
      },
    });

    assert.deepEqual(calls1, [GEMINI_API_URL, META_API_URL]);
    assert.equal(metaResult.engine, "meta");
    assert.equal(metaResult.fallbackUsed, false);
    assert.equal(metaResult.factCheck.allBacked, true);

    const calls2: string[] = [];
    const rulesResult = await rewriteSentenceWithAi({
      sentence: "I built idempotent webhook retry queues in TypeScript.",
      mode: "warmer",
      allowedFacts,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        calls2.push(String(input));
        return new Response("err", { status: 500 });
      },
    });

    assert.deepEqual(calls2, [GEMINI_API_URL, META_API_URL]);
    assert.equal(rulesResult.engine, "rules");
    assert.equal(rulesResult.fallbackUsed, true);
    assert.ok(rulesResult.note?.includes("AI unavailable"));
  });

  it("retains still-present interest factId (e.g. AI agents) in rewritten sentence factCheck", async () => {
    const interestFact: Fact = {
      id: "f-ai-agents",
      userId: "u1",
      personId: null,
      companyId: null,
      label: "interest",
      value: "AI agents",
      source: "answer",
      verified: true,
      createdAt: "2026-12-05T00:00:00.000Z",
    };
    const factsWithInterest = buildAllowedFacts({
      profile,
      facts: [...facts, interestFact],
      person,
      company,
    });

    const result = await rewriteSentenceWithAi({
      sentence:
        "I wanted to reach out and share my interest in AI agents with Razorpay.",
      mode: "shorter",
      allowedFacts: factsWithInterest,
      apiKey: "gemini-key",
      metaApiKey: null,
      fetchFn: async () =>
        geminiOkResponse({
          rewritten: "I focus on AI agents and follow Razorpay closely.",
        }),
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.factCheck.allBacked, true);
    assert.equal(result.factCheck.sentences[0]?.status, "supported");
    assert.ok(
      result.factCheck.sentences[0]?.factIds.includes("user-fact-f-ai-agents")
    );
  });

  it("rules fallback (no AI keys) shortens varied sentences and emits only factIds present in output", async () => {
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevMeta = process.env.META_LLAMA_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.META_LLAMA_API_KEY;

    try {
      const inputs = [
        "I studied at IIT Roorkee.",
        "I wanted to reach out and share my TypeScript work with Razorpay.",
        "I am focused on Fintech and have been following Razorpay closely.",
        "I studied at IIT Roorkee, which prepared me well for building with TypeScript.",
      ];

      const factById = new Map(allowedFacts.map((f) => [f.id, f]));

      for (const sentence of inputs) {
        const res = await rewriteSentenceWithAi({
          sentence,
          mode: "shorter",
          allowedFacts,
        });
        assert.equal(res.engine, "rules");
        assert.equal(res.fallbackUsed, true);
        assert.ok(
          res.rewritten.length < sentence.length,
          `Expected shorter output for "${sentence}", got "${res.rewritten}"`
        );
        assert.equal(res.factCheck.allBacked, true);

        for (const checked of res.factCheck.sentences) {
          for (const fid of checked.factIds) {
            const fact = factById.get(fid);
            assert.ok(fact, `Emitted factId ${fid} must exist in allowedFacts`);
            const lowerOut = res.rewritten.toLowerCase();
            const lowerVal = fact.value.toLowerCase();
            assert.ok(
              lowerOut.includes(lowerVal) ||
                lowerVal
                  .split(/\s+/)
                  .some((tok) => tok.length >= 3 && lowerOut.includes(tok)),
              `Fact "${fact.value}" (${fid}) must be present in "${res.rewritten}"`
            );
          }
        }
      }

      // Specifically verify dropped trailing clause factId is NOT emitted
      const trimmedClause = await rewriteSentenceWithAi({
        sentence:
          "I studied at IIT Roorkee, which prepared me well for building with TypeScript.",
        mode: "shorter",
        allowedFacts,
      });
      const emittedIds = trimmedClause.factCheck.sentences.flatMap(
        (s) => s.factIds
      );
      if (!trimmedClause.rewritten.includes("TypeScript")) {
        assert.equal(emittedIds.includes("user-fact-f2"), false);
      }
      if (trimmedClause.rewritten.includes("IIT Roorkee")) {
        assert.ok(emittedIds.includes("user-fact-f1"));
      }
    } finally {
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      if (prevMeta !== undefined) process.env.META_LLAMA_API_KEY = prevMeta;
    }
  });
});
