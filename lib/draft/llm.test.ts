import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company, Fact, Person, Profile } from "@/lib/types";
import { buildAllowedFacts } from "./facts";
import { generateDraftWithOptionalLlm } from "./llm";

const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
const META_URL = "https://api.meta.ai/v1/chat/completions";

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

function getValidPayloadJson(allowedFactIds: {
  eduId: string;
  companyId: string;
}) {
  return JSON.stringify({
    subject: "IIT Roorkee and Razorpay",
    sentences: [
      { text: "Hi Shashank,", factIds: [] },
      {
        text: "I studied at IIT Roorkee and have been following Razorpay.",
        factIds: [allowedFactIds.eduId, allowedFactIds.companyId],
      },
      { text: "Would you be open to a quick 10-minute chat?", factIds: [] },
    ],
  });
}

function getTestIds() {
  const allowed = buildAllowedFacts({ profile, facts, person, company });
  const eduId = allowed.find((f) => f.text.includes("IIT Roorkee"))?.id;
  const companyId = allowed.find((f) => f.role === "company_name")?.id;
  assert.ok(eduId && companyId);
  return { allowed, eduId, companyId };
}

function geminiOkResponse(text: string): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text }] } }],
    }),
    { status: 200 }
  );
}

function metaOkResponse(
  content: string | null,
  finishReason = "stop"
): Response {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: finishReason, message: { content } }],
    }),
    { status: 200 }
  );
}

interface RecordedCall {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

describe("generateDraftWithOptionalLlm fallback chain (Gemini -> Meta -> template)", () => {
  it("uses Gemini when it succeeds and strips markdown json fences", async () => {
    const { eduId, companyId } = getTestIds();
    const calls: RecordedCall[] = [];
    const fencedJson = `\`\`\`json\n${getValidPayloadJson({ eduId, companyId })}\n\`\`\``;

    const result = await generateDraftWithOptionalLlm({
      profile,
      facts,
      person,
      company,
      tone: "short",
      apiKey: "gemini-test-key",
      metaApiKey: "meta-test-key",
      fetchFn: async (input, init) => {
        calls.push({
          url: String(input),
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return geminiOkResponse(fencedJson);
      },
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, GEMINI_URL);
    assert.equal(result.engine, "gemini");
    assert.equal(result.llmFallback, false);
    assert.equal(result.fallbackReason, undefined);
    assert.equal(result.subject, "IIT Roorkee and Razorpay");
  });

  it("switches immediately from Gemini to Meta on 429 and verifies Meta request shape", async () => {
    const { eduId, companyId } = getTestIds();
    const calls: RecordedCall[] = [];
    const validJson = getValidPayloadJson({ eduId, companyId });

    const result = await generateDraftWithOptionalLlm({
      profile,
      facts,
      person,
      company,
      tone: "short",
      apiKey: "gemini-test-key",
      metaApiKey: "fake-meta-key-for-test",
      fetchFn: async (input, init) => {
        const url = String(input);
        calls.push({
          url,
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        if (url === GEMINI_URL) {
          return new Response("rate limited", { status: 429 });
        }
        return metaOkResponse(validJson);
      },
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, GEMINI_URL);
    assert.equal(calls[1].url, META_URL);
    assert.equal(
      calls[1].headers.get("authorization"),
      "Bearer fake-meta-key-for-test"
    );
    assert.equal(calls[1].body.model, "muse-ember-1.0");
    assert.equal(calls[1].body.max_tokens, 1500);
    assert.equal(calls[1].body.reasoning_effort, "low");
    assert.deepEqual(calls[1].body.response_format, { type: "json_object" });
    assert.equal(result.engine, "meta");
    assert.equal(result.llmFallback, false);
    assert.equal(result.fallbackReason, "gemini:http_429");
  });

  it("switches from Gemini 500 to Meta", async () => {
    const { eduId, companyId } = getTestIds();
    const calls: string[] = [];
    const validJson = getValidPayloadJson({ eduId, companyId });

    const result = await generateDraftWithOptionalLlm({
      profile,
      facts,
      person,
      company,
      tone: "short",
      apiKey: "gemini-test-key",
      metaApiKey: "fake-meta-key-for-test",
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === GEMINI_URL) {
          return new Response("server error", { status: 500 });
        }
        return metaOkResponse(`\`\`\`json\n${validJson}\n\`\`\``);
      },
    });

    assert.deepEqual(calls, [GEMINI_URL, META_URL]);
    assert.equal(result.engine, "meta");
    assert.equal(result.llmFallback, false);
    assert.equal(result.fallbackReason, "gemini:http_500");
  });

  it("switches fast (<1s) from Gemini AbortError or timeoutMs exceeded to Meta", async () => {
    const { eduId, companyId } = getTestIds();
    const validJson = getValidPayloadJson({ eduId, companyId });

    // Case A: fake fetch rejects with AbortError
    const t0 = performance.now();
    const abortRes = await generateDraftWithOptionalLlm({
      profile,
      facts,
      person,
      company,
      tone: "short",
      apiKey: "gemini-test-key",
      metaApiKey: "fake-meta-key-for-test",
      timeoutMs: 50,
      fetchFn: async (input) => {
        const url = String(input);
        if (url === GEMINI_URL) {
          throw new DOMException("Aborted", "AbortError");
        }
        return metaOkResponse(validJson);
      },
    });
    const abortElapsed = performance.now() - t0;
    assert.equal(abortRes.engine, "meta");
    assert.equal(abortRes.fallbackReason, "gemini:timeout");
    assert.ok(abortElapsed < 1_000, `Expected fast switch, got ${abortElapsed}ms`);

    // Case B: fake fetch exceeds timeoutMs without resolving
    const t1 = performance.now();
    const timeoutRes = await generateDraftWithOptionalLlm({
      profile,
      facts,
      person,
      company,
      tone: "short",
      apiKey: "gemini-test-key",
      metaApiKey: "fake-meta-key-for-test",
      timeoutMs: 30,
      fetchFn: async (input) => {
        const url = String(input);
        if (url === GEMINI_URL) {
          return new Promise<Response>(() => {});
        }
        return metaOkResponse(validJson);
      },
    });
    const timeoutElapsed = performance.now() - t1;
    assert.equal(timeoutRes.engine, "meta");
    assert.equal(timeoutRes.fallbackReason, "gemini:timeout");
    assert.ok(
      timeoutElapsed < 1_000,
      `Expected fast timeout switch, got ${timeoutElapsed}ms`
    );
  });

  it("switches from Gemini invalid JSON, schema fail, and bad fact ids to Meta", async () => {
    const { eduId, companyId } = getTestIds();
    const validJson = getValidPayloadJson({ eduId, companyId });

    const cases: Array<{ payload: string; expectedReason: string }> = [
      { payload: "{not-json", expectedReason: "gemini:invalid_json" },
      {
        payload: JSON.stringify({ subject: "Hi", sentences: [] }),
        expectedReason: "gemini:schema_failed",
      },
      {
        payload: JSON.stringify({
          subject: "Hi",
          sentences: [
            { text: "Hi Shashank,", factIds: [] },
            { text: "I worked at Google.", factIds: ["fake-id"] },
            { text: "Can we talk?", factIds: [] },
          ],
        }),
        expectedReason: "gemini:bad_fact_id",
      },
    ];

    for (const c of cases) {
      const res = await generateDraftWithOptionalLlm({
        profile,
        facts,
        person,
        company,
        tone: "short",
        apiKey: "gemini-test-key",
        metaApiKey: "fake-meta-key-for-test",
        fetchFn: async (input) => {
          const url = String(input);
          if (url === GEMINI_URL) {
            return geminiOkResponse(c.payload);
          }
          return metaOkResponse(validJson);
        },
      });

      assert.equal(res.engine, "meta");
      assert.equal(res.llmFallback, false);
      assert.equal(res.fallbackReason, c.expectedReason);
    }
  });

  it("skips Gemini and calls Meta directly when Gemini key is missing", async () => {
    const { eduId, companyId } = getTestIds();
    const calls: string[] = [];

    const res = await generateDraftWithOptionalLlm({
      profile,
      facts,
      person,
      company,
      tone: "short",
      apiKey: null,
      metaApiKey: "fake-meta-key-for-test",
      fetchFn: async (input) => {
        calls.push(String(input));
        return metaOkResponse(getValidPayloadJson({ eduId, companyId }));
      },
    });

    assert.deepEqual(calls, [META_URL]);
    assert.equal(res.engine, "meta");
    assert.equal(res.llmFallback, false);
    assert.equal(res.fallbackReason, undefined);
  });

  it("falls back to template on Meta 500, null content (finish_reason=length), or invalid JSON", async () => {
    const metaFailures: Array<{
      res: Response;
      expectedReason: string;
    }> = [
      {
        res: new Response("err", { status: 500 }),
        expectedReason: "meta:http_500",
      },
      {
        res: metaOkResponse(null, "length"),
        expectedReason: "meta:empty_content",
      },
      {
        res: metaOkResponse("not valid json"),
        expectedReason: "meta:invalid_json",
      },
    ];

    for (const failure of metaFailures) {
      const calls: string[] = [];
      const result = await generateDraftWithOptionalLlm({
        profile,
        facts,
        person,
        company,
        tone: "short",
        apiKey: null,
        metaApiKey: "fake-meta-key-for-test",
        fetchFn: async (input) => {
          calls.push(String(input));
          return failure.res;
        },
      });

      assert.deepEqual(calls, [META_URL]);
      assert.equal(result.engine, "template");
      assert.equal(result.llmFallback, true);
      assert.equal(result.fallbackReason, failure.expectedReason);
    }
  });

  it("uses template with zero fetch calls when both keys are missing", async () => {
    let fetchCount = 0;
    const result = await generateDraftWithOptionalLlm({
      profile,
      facts,
      person,
      company,
      tone: "short",
      apiKey: null,
      metaApiKey: null,
      fetchFn: async () => {
        fetchCount += 1;
        return new Response("should not be called", { status: 500 });
      },
    });

    assert.equal(fetchCount, 0);
    assert.equal(result.engine, "template");
    assert.equal(result.llmFallback, false);
    assert.equal(result.fallbackReason, undefined);
  });

  it("rejects LLM output ending with placeholder Candidate and uses sessionUserName or omits signature name", async () => {
    const result = await generateDraftWithOptionalLlm({
      profile: null,
      sessionUserName: "Priya Nair",
      facts,
      person,
      company,
      tone: "warm",
      apiKey: "gemini-test-key",
      metaApiKey: null,
      fetchFn: async () =>
        geminiOkResponse(
          JSON.stringify({
            subject: "Razorpay note",
            sentences: [
              { text: "Hi Shashank,", factIds: [] },
              {
                text: "I studied at IIT Roorkee and follow Razorpay.",
                factIds: [getTestIds().eduId, getTestIds().companyId],
              },
              { text: "Can we chat?", factIds: [] },
              { text: "Best regards, Candidate", factIds: [] },
            ],
          })
        ),
    });

    assert.equal(result.engine, "template");
    assert.equal(result.llmFallback, true);
    assert.equal(result.body.includes("Candidate"), false);
    assert.ok(result.body.includes("Priya"));
  });
});
