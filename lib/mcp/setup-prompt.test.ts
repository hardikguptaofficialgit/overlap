import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildSetupPrompt,
  DEFAULT_MCP_ORIGIN,
  MCP_TOKEN_PLACEHOLDER,
} from "./setup-prompt";
import { MCP_TOOL_DEFINITIONS } from "./tools";

describe("buildSetupPrompt", () => {
  const validToolNames = new Set(MCP_TOOL_DEFINITIONS.map((t) => t.name));

  it("uses placeholder YOUR_OVERLAP_TOKEN when no token is provided", () => {
    const promptNoToken = buildSetupPrompt({
      origin: "https://overlap.example",
    });
    assert.ok(promptNoToken.includes(MCP_TOKEN_PLACEHOLDER));
    assert.ok(promptNoToken.includes(`Authorization: Bearer ${MCP_TOKEN_PLACEHOLDER}`));

    const promptBlankToken = buildSetupPrompt({
      origin: "https://overlap.example",
      token: "   ",
    });
    assert.ok(promptBlankToken.includes(MCP_TOKEN_PLACEHOLDER));
  });

  it("plugs in the given token and omits the placeholder", () => {
    const sampleToken = "ovl_test_abc123xyz";
    const prompt = buildSetupPrompt({
      origin: "https://overlap.example",
      token: sampleToken,
    });
    assert.ok(prompt.includes(sampleToken));
    assert.ok(prompt.includes(`Authorization: Bearer ${sampleToken}`));
    assert.equal(prompt.includes(MCP_TOKEN_PLACEHOLDER), false);
  });

  it("uses the provided origin for /api/mcp and falls back to default origin when empty", () => {
    const custom = buildSetupPrompt({
      origin: "http://localhost:3000/",
    });
    assert.ok(custom.includes("http://localhost:3000/api/mcp"));
    assert.equal(custom.includes("http://localhost:3000//api/mcp"), false);

    const fallback = buildSetupPrompt({ origin: "   " });
    assert.ok(fallback.includes(`${DEFAULT_MCP_ORIGIN}/api/mcp`));
  });

  it("covers all target clients, verification checks, and workflows", () => {
    const prompt = buildSetupPrompt({ origin: DEFAULT_MCP_ORIGIN });
    for (const client of ["Cursor", "Claude", "ChatGPT", "Codex", "Antigravity"]) {
      assert.ok(prompt.includes(client), `Expected client ${client}`);
    }
    assert.ok(prompt.includes("Streamable HTTP"));
    assert.ok(prompt.includes("initialize"));
    assert.ok(prompt.includes("tools/list"));
    assert.ok(prompt.includes("list_matches"));
    assert.ok(prompt.includes("PASS") && prompt.includes("FAIL"));
    assert.ok(prompt.includes("Day-3 or Day-7"));
    assert.ok(prompt.includes("daily send cap"));
    assert.ok(prompt.includes("do-not-contact"));
  });

  it("mentions only tool names that exist in lib/mcp/tools.ts", () => {
    const prompt = buildSetupPrompt({ origin: DEFAULT_MCP_ORIGIN });
    const backtickedIdentifiers = Array.from(
      prompt.matchAll(/`([a-z][a-z0-9_]*)`/g),
      (m) => m[1]
    );
    assert.ok(backtickedIdentifiers.length > 0);
    for (const name of backtickedIdentifiers) {
      assert.ok(
        validToolNames.has(name),
        `Unknown tool name "${name}" found in setup prompt`
      );
    }

    for (const expected of [
      "list_matches",
      "create_draft",
      "fact_check_draft",
      "get_board",
      "list_tasks",
      "write_follow_up",
      "sync_replies",
      "suggest_reply",
      "get_send_status",
      "send_email",
      "list_do_not_contact",
    ]) {
      assert.ok(
        prompt.includes(`\`${expected}\``),
        `Expected workflow tool \`${expected}\` in setup prompt`
      );
    }
  });

  it('never uses the word "real" in the prompt or MCP settings card UI', () => {
    const promptWithPlaceholder = buildSetupPrompt({
      origin: DEFAULT_MCP_ORIGIN,
    });
    const promptWithToken = buildSetupPrompt({
      origin: DEFAULT_MCP_ORIGIN,
      token: "ovl_sample_token",
    });
    assert.equal(/\breal\b/i.test(promptWithPlaceholder), false);
    assert.equal(/\breal\b/i.test(promptWithToken), false);

    const cardSource = fs.readFileSync(
      path.join(process.cwd(), "components", "mcp-settings-card.tsx"),
      "utf8"
    );
    assert.equal(/\breal\b/i.test(cardSource), false);
  });
});
