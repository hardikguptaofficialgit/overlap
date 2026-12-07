import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GEMINI_API_URL, META_API_URL } from "./provider";
import { extractCvWithAi } from "./extract-cv";

const SAMPLE_TEXT = `Aarav Sharma
Bangalore, Karnataka | aarav@example.com

Education
B.Tech in CSE, IITB (2022 - 2026)

Experience
Software Intern, Zepto (Summer 2025)
- Built APIs with Postgres and TypeScript.

Interests
Distributed systems, indie rock climbing
`;

function geminiOkResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
    { status: 200 }
  );
}

function metaOkResponse(
  payload: unknown,
  finishReason = "stop"
): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          finish_reason: finishReason,
          message: { content: payload === null ? null : JSON.stringify(payload) },
        },
      ],
    }),
    { status: 200 }
  );
}

describe("extractCvWithAi", () => {
  it("keeps grounded values and known aliases while dropping hallucinated values", async () => {
    const result = await extractCvWithAi(SAMPLE_TEXT, {
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        assert.equal(String(input), GEMINI_API_URL);
        return geminiOkResponse({
          name: "Aarav Sharma",
          college: ["IIT Bombay", "Stanford University"],
          companies: ["Zepto", "Hallucinated Corp"],
          skills: ["PostgreSQL", "TypeScript", "Rust"],
          city: "Bengaluru",
          interests: ["indie rock climbing", "skydiving"],
        });
      },
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.name, "Aarav Sharma");

    const valuesByKind = (kind: string) =>
      result.facts.filter((f) => f.kind === kind).map((f) => f.value);

    assert.ok(valuesByKind("education").includes("IIT Bombay"));
    assert.equal(valuesByKind("education").includes("Stanford University"), false);

    assert.ok(valuesByKind("company").includes("Zepto"));
    assert.equal(valuesByKind("company").includes("Hallucinated Corp"), false);

    assert.ok(valuesByKind("skill").includes("PostgreSQL"));
    assert.ok(valuesByKind("skill").includes("TypeScript"));
    assert.equal(valuesByKind("skill").includes("Rust"), false);

    assert.ok(valuesByKind("location").includes("Bengaluru"));

    assert.ok(valuesByKind("interest").includes("indie rock climbing"));
    assert.equal(valuesByKind("interest").includes("skydiving"), false);
  });

  it("drops hallucinated name when name is not in CV text", async () => {
    const result = await extractCvWithAi(SAMPLE_TEXT, {
      apiKey: "gemini-key",
      metaApiKey: null,
      fetchFn: async () =>
        geminiOkResponse({
          name: "Fake Person",
          college: [],
          companies: [],
          skills: [],
          city: null,
          interests: [],
        }),
    });

    assert.equal(result.engine, "gemini");
    assert.equal(result.name, null);
  });

  it("falls back from Gemini failure to Meta Muse", async () => {
    const calls: string[] = [];
    const result = await extractCvWithAi(SAMPLE_TEXT, {
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === GEMINI_API_URL) {
          return new Response("rate limit", { status: 429 });
        }
        return metaOkResponse({
          name: "Aarav Sharma",
          college: ["IIT Bombay"],
          companies: ["Zepto"],
          skills: ["TypeScript"],
          city: "Bengaluru",
          interests: ["Distributed systems"],
        });
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "meta");
    assert.equal(result.name, "Aarav Sharma");
    assert.ok(result.facts.some((f) => f.kind === "company" && f.value === "Zepto"));
    assert.ok(
      result.facts.some(
        (f) => f.kind === "interest" && f.value === "Distributed systems"
      )
    );
  });

  it("falls back to rules when both Gemini and Meta fail", async () => {
    const calls: string[] = [];
    const result = await extractCvWithAi(SAMPLE_TEXT, {
      apiKey: "gemini-key",
      metaApiKey: "meta-key",
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === GEMINI_API_URL) {
          return new Response("server error", { status: 500 });
        }
        return metaOkResponse(null, "length");
      },
    });

    assert.deepEqual(calls, [GEMINI_API_URL, META_API_URL]);
    assert.equal(result.engine, "rules");
    assert.equal(result.name, null);
    assert.ok(result.facts.some((f) => f.kind === "education" && f.value === "IIT Bombay"));
    assert.ok(result.facts.some((f) => f.kind === "company" && f.value === "Zepto"));
    assert.ok(result.facts.some((f) => f.kind === "skill" && f.value === "PostgreSQL"));
  });
});
