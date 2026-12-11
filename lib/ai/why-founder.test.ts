import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Company, MatchReason, Person } from "@/lib/types";
import { GEMINI_API_URL, META_API_URL } from "./provider";
import {
  buildRulesWhyFounderSummary,
  generateWhyFounderSummary,
  validateWhyFounderSummary,
} from "./why-founder";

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

const reasons: MatchReason[] = [
  {
    kind: "education",
    userFact: "IIT Roorkee",
    personFact: "IIT Roorkee",
    label: "Both studied at IIT Roorkee",
    weight: 30,
    source: "Your CV + public founder bio",
  },
  {
    kind: "location",
    userFact: "Bengaluru",
    personFact: "Bengaluru",
    label: "Both in Bengaluru",
    weight: 15,
    source: "Your answers + company info",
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

describe("lib/ai/why-founder", () => {
  it("keeps grounded summary from Gemini and sanitizes dashes", async () => {
    const result = await generateWhyFounderSummary({
      person,
      company,
      reasons,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        assert.equal(String(input), GEMINI_API_URL);
        return geminiOkResponse({
          summary:
            "You and Shashank Kumar both studied at IIT Roorkee — and both are based in Bengaluru. He is Co-founder & CTO at Razorpay.",
        });
      },
    });

    assert.equal(result.engine, "gemini");
    assert.ok(result.summary.includes("IIT Roorkee"));
    assert.ok(result.summary.includes("Razorpay"));
    assert.equal(result.summary.includes("—"), false);
  });

  it("drops ungrounded proper nouns and falls back to rules when both LLMs hallucinate", async () => {
    const validation = validateWhyFounderSummary(
      "Shashank Kumar studied at Stanford University before building Razorpay.",
      { person, company, reasons }
    );
    assert.equal(validation.ok, false);

    const calls: string[] = [];
    const result = await generateWhyFounderSummary({
      person,
      company,
      reasons,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === GEMINI_API_URL) {
          return geminiOkResponse({
            summary:
              "Shashank Kumar studied at Stanford University and leads Razorpay.",
          });
        }
        return metaOkResponse({
          summary:
            "Shashank Kumar previously raised Series D from Sequoia before Razorpay.",
        });
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "rules");
    assert.equal(result.summary.includes("Stanford"), false);
    assert.equal(result.summary.includes("Sequoia"), false);
    assert.ok(result.summary.includes("Shashank Kumar"));
    assert.ok(result.summary.includes("Razorpay"));
  });

  it("falls back from Gemini 500 to Meta Muse ok", async () => {
    const calls: string[] = [];
    const result = await generateWhyFounderSummary({
      person,
      company,
      reasons,
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === GEMINI_API_URL) {
          return new Response("upstream error", { status: 500 });
        }
        return metaOkResponse({
          summary:
            "Shashank Kumar overlaps with you on IIT Roorkee and Bengaluru while leading Razorpay.",
        });
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "meta");
    assert.ok(result.summary.includes("IIT Roorkee"));
  });

  it("falls back to rules when both Gemini 500 and Meta 500 fail, including with zero overlap reasons", async () => {
    const calls: string[] = [];
    const result = await generateWhyFounderSummary({
      person,
      company,
      reasons: [],
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        calls.push(String(input));
        return new Response("server error", { status: 500 });
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "rules");
    assert.equal(
      result.summary,
      buildRulesWhyFounderSummary({ person, company, reasons: [] })
    );
    assert.ok(result.summary.includes("Shashank Kumar"));
    assert.ok(result.summary.includes("Razorpay"));
  });
});
