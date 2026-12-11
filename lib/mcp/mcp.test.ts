import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getRequestOrigin } from "@/lib/integrations/google";
import { handleMcpHttpRequest } from "@/lib/mcp/server";
import {
  authenticateMcpBearerToken,
  constantTimeHashEqual,
  expireApiTokenForDev,
  generateApiTokenMaterial,
  hashApiToken,
} from "@/lib/mcp/tokens";
import { mcpTokenRateLimiter } from "@/lib/rate-limit";
import { createFileStore, type OverlapStore } from "@/lib/store";
import type { ApiToken, ApiTokenScope, Draft } from "@/lib/types";

function parseToolJson(result: {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}) {
  const text = result.content?.[0]?.text ?? "{}";
  return JSON.parse(text) as Record<string, unknown>;
}

async function createTokenInStore(
  store: OverlapStore,
  userId: string,
  scopes: ApiTokenScope[],
  overrides?: Partial<ApiToken>
): Promise<{ rawToken: string; token: ApiToken }> {
  const { rawToken, prefix, hash } = generateApiTokenMaterial();
  const now = new Date().toISOString();
  const token: ApiToken = {
    id: randomUUID(),
    userId,
    name: "Test Token",
    prefix,
    hash,
    scopes,
    createdAt: now,
    lastUsedAt: null,
    expiresAt: null,
    revokedAt: null,
    ...overrides,
  };
  const saved = await store.saveApiToken(userId, token);
  return { rawToken, token: saved };
}

function createInProcessClient(input: {
  rawToken: string;
  store: OverlapStore;
  fetchFn?: typeof fetch;
  dailyCap?: number;
}) {
  const transport = new StreamableHTTPClientTransport(
    new URL("http://127.0.0.1:3000/api/mcp"),
    {
      requestInit: {
        headers: {
          Authorization: `Bearer ${input.rawToken}`,
        },
      },
      fetch: async (url, init) => {
        const req = new Request(url.toString(), init);
        return handleMcpHttpRequest(req, {
          store: input.store,
          fetchFn: input.fetchFn,
          dailyCap: input.dailyCap,
        });
      },
    }
  );
  const client = new Client({ name: "mcp-test-client", version: "1.0.0" });
  return { client, transport };
}

describe("Overlap MCP server, tokens, agent mode, and guards", () => {
  let tmpDir: string;
  let store: OverlapStore;
  const userA = "mcp-user-a";
  const userB = "mcp-user-b";
  let draftAId: string;
  let draftBId: string;
  let taskBId: string;
  let prevGeminiKey: string | undefined;
  let prevMetaKey: string | undefined;

  before(async () => {
    prevGeminiKey = process.env.GEMINI_API_KEY;
    prevMetaKey = process.env.META_LLAMA_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.META_LLAMA_API_KEY;
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-mcp-test-"));
    store = createFileStore(tmpDir);
    const now = new Date().toISOString();

    await store.saveProfile(userA, {
      id: userA,
      userId: userA,
      name: "Aarav Test",
      email: "aarav@overlap.local",
      headline: "IIT Bombay · Fintech",
      summary: "Built UPI payments infrastructure.",
      skills: ["TypeScript", "Payments"],
      targetSectors: ["Fintech"],
      targetCities: ["Bengaluru"],
      proofOfWork: "Built UPI payments engine",
      cvFileName: null,
      cvText: "IIT Bombay\nTypeScript\nPayments",
      answers: {
        hometown: "Pune",
        collegeCity: "Mumbai",
        activities: "Open source payments",
        interests: "Fintech",
        targetSectors: ["Fintech"],
      },
      updatedAt: now,
    });

    await store.saveFact(userA, {
      id: "fact-a-1",
      userId: userA,
      personId: null,
      companyId: null,
      label: "education",
      value: "IIT Bombay",
      source: "cv",
      verified: true,
      createdAt: now,
    });

    const draftA: Draft = {
      id: "draft-a-1",
      userId: userA,
      personId: "harshil-mathur",
      companyId: "razorpay",
      toEmail: "harshil@razorpay.com",
      subject: "Quick note on Razorpay",
      body: "Hi Harshil, I studied at IIT Bombay and work on payments.",
      status: "draft",
      tone: "short",
      engine: "template",
      seed: 0,
      generatedSubject: "Quick note on Razorpay",
      generatedBody: "Hi Harshil, I studied at IIT Bombay and work on payments.",
      generatedSentences: [
        {
          text: "Hi Harshil, I studied at IIT Bombay and work on payments.",
          factIds: ["fact-a-1"],
          neutral: true,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    await store.saveDraft(userA, draftA);
    draftAId = draftA.id;

    const draftB: Draft = {
      id: "draft-b-1",
      userId: userB,
      personId: "harshil-mathur",
      companyId: "razorpay",
      toEmail: "harshil@razorpay.com",
      subject: "Secret draft B",
      body: "Hi Harshil, private draft B.",
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };
    await store.saveDraft(userB, draftB);
    draftBId = draftB.id;

    const taskB = await store.saveTask(userB, {
      id: "task-b-1",
      userId: userB,
      draftId: draftBId,
      personId: "harshil-mathur",
      title: "User B private task",
      notes: "",
      dueAt: now,
      kind: "custom",
      status: "open",
      calendarEventId: null,
      calendarSyncedAt: null,
      createdAt: now,
    });
    taskBId = taskB.id;

    await store.saveDoNotContact(userB, {
      id: "dnc-b-1",
      userId: userB,
      entry: "blocked-b@example.com",
      kind: "email",
      reason: "User B rule",
      createdAt: now,
    });
  });

  after(async () => {
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevMetaKey !== undefined) process.env.META_LLAMA_API_KEY = prevMetaKey;
    await mcpTokenRateLimiter.reset();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("generates ovl_ tokens, hashes with sha256, verifies constant-time, and rejects missing/malformed/unknown/expired/revoked", async () => {
    const mat = generateApiTokenMaterial();
    assert.ok(mat.rawToken.startsWith("ovl_"));
    assert.equal(mat.prefix, mat.rawToken.slice(0, 8));
    assert.equal(mat.hash, hashApiToken(mat.rawToken));
    assert.equal(constantTimeHashEqual(mat.hash, mat.hash), true);
    assert.equal(constantTimeHashEqual(mat.hash, "0".repeat(64)), false);

    const { rawToken, token } = await createTokenInStore(store, userA, ["read"]);
    assert.notEqual(token.hash, rawToken);

    const validAuth = await authenticateMcpBearerToken(
      `Bearer ${rawToken}`,
      store
    );
    assert.equal(validAuth.ok, true);
    if (validAuth.ok) {
      assert.equal(validAuth.userId, userA);
      assert.ok(validAuth.token.lastUsedAt);
    }

    // Missing / malformed / unknown / expired / revoked -> 401 with WWW-Authenticate
    const expiredToken = await createTokenInStore(store, userA, ["read"], {
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const revokedToken = await createTokenInStore(store, userA, ["read"], {
      revokedAt: new Date().toISOString(),
    });

    const badHeaders = [
      null,
      "Basic abc",
      "Bearer not_an_ovl_token",
      `Bearer ovl_${"a".repeat(43)}`,
      `Bearer ${expiredToken.rawToken}`,
      `Bearer ${revokedToken.rawToken}`,
    ];

    for (const authHeader of badHeaders) {
      const headers = new Headers({
        "Content-Type": "application/json",
        Accept: "application/json",
      });
      if (authHeader) headers.set("Authorization", authHeader);

      const res = await handleMcpHttpRequest(
        new Request("http://127.0.0.1:3000/api/mcp", {
          method: "POST",
          headers,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: {
              protocolVersion: "2025-03-26",
              capabilities: {},
              clientInfo: { name: "test", version: "1.0" },
            },
          }),
        }),
        { store }
      );
      assert.equal(res.status, 401);
      assert.equal(
        res.headers.get("www-authenticate"),
        authHeader === null
          ? 'Bearer realm="overlap"'
          : 'Bearer realm="overlap", error="invalid_token"'
      );
      const body = (await res.json()) as {
        error?: { code?: number; message?: string };
      };
      assert.equal(body.error?.message, "Authentication required.");
    }
  });

  it("supports end-to-end in-process SDK Client + StreamableHTTPClientTransport tools/list and tools/call", async () => {
    const { rawToken } = await createTokenInStore(store, userA, [
      "read",
      "draft",
    ]);
    const { client, transport } = createInProcessClient({ rawToken, store });
    await client.connect(transport);

    const listRes = await client.listTools();
    assert.ok(listRes.tools.length >= 30);
    assert.ok(listRes.tools.some((t) => t.name === "get_profile"));
    assert.ok(listRes.tools.some((t) => t.name === "send_email"));

    const profileRes = await client.callTool({
      name: "get_profile",
      arguments: {},
    });
    assert.equal(profileRes.isError, undefined);
    const profileJson = parseToolJson(profileRes as never);
    assert.equal(
      (profileJson.profile as { name?: string })?.name,
      "Aarav Test"
    );

    // JSON response negotiation when Accept: application/json only
    const jsonOnlyRes = await handleMcpHttpRequest(
      new Request("http://127.0.0.1:3000/api/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "get_profile", arguments: {} },
        }),
      }),
      { store }
    );
    assert.equal(jsonOnlyRes.status, 200);
    assert.ok(
      jsonOnlyRes.headers.get("content-type")?.includes("application/json")
    );

    await client.close();
  });

  it("enforces user isolation (user A cannot read/mutate user B draft, task, or DNC), scopes, Zod bad input, empty lists, and pagination", async () => {
    const { rawToken } = await createTokenInStore(store, userA, ["read"]);
    const { client, transport } = createInProcessClient({ rawToken, store });
    await client.connect(transport);

    // Cross-user isolation -> NOT_FOUND
    const foreignDraft = await client.callTool({
      name: "get_draft",
      arguments: { draftId: draftBId },
    });
    assert.equal(foreignDraft.isError, true);
    assert.equal(parseToolJson(foreignDraft as never).code, "NOT_FOUND");

    // Scope enforcement -> FORBIDDEN_SCOPE
    const forbiddenSend = await client.callTool({
      name: "send_email",
      arguments: {
        draftId: draftAId,
        to: "harshil@razorpay.com",
        idempotencyKey: "k-scope",
      },
    });
    assert.equal(forbiddenSend.isError, true);
    assert.equal(
      parseToolJson(forbiddenSend as never).code,
      "FORBIDDEN_SCOPE"
    );

    // Empty lists return [] not errors
    const dncList = await client.callTool({
      name: "list_do_not_contact",
      arguments: {},
    });
    assert.equal(dncList.isError, undefined);
    assert.deepEqual(parseToolJson(dncList as never).items, []);

    const tasksList = await client.callTool({
      name: "list_tasks",
      arguments: {},
    });
    assert.equal(tasksList.isError, undefined);
    assert.deepEqual(parseToolJson(tasksList as never).items, []);

    // Pagination on matches
    const page1 = await client.callTool({
      name: "list_matches",
      arguments: { limit: 2 },
    });
    assert.equal(page1.isError, undefined);
    const p1Json = parseToolJson(page1 as never);
    assert.equal((p1Json.items as unknown[]).length, 2);
    assert.equal(p1Json.nextCursor, "2");

    const page2 = await client.callTool({
      name: "list_matches",
      arguments: { limit: 2, cursor: "2" },
    });
    const p2Json = parseToolJson(page2 as never);
    assert.equal((p2Json.items as unknown[]).length, 2);

    // Zod bad input -> clean isError: true with { code, message } without stack trace
    const badInput = await client.callTool({
      name: "list_matches",
      arguments: { limit: 999 },
    });
    assert.equal(badInput.isError, true);
    const badJson = parseToolJson(badInput as never);
    assert.equal(badJson.code, "VALIDATION_ERROR");
    assert.ok(!String(badJson.message).includes("\n    at "));

    await client.close();

    // User A with draft scope still gets NOT_FOUND on User B's task and DNC
    const { rawToken: draftToken } = await createTokenInStore(store, userA, [
      "read",
      "draft",
    ]);
    const draftClient = createInProcessClient({ rawToken: draftToken, store });
    await draftClient.client.connect(draftClient.transport);

    const foreignTask = await draftClient.client.callTool({
      name: "complete_task",
      arguments: { taskId: taskBId },
    });
    assert.equal(foreignTask.isError, true);
    assert.equal(parseToolJson(foreignTask as never).code, "NOT_FOUND");

    const foreignDnc = await draftClient.client.callTool({
      name: "remove_do_not_contact",
      arguments: { entry: "blocked-b@example.com" },
    });
    assert.equal(foreignDnc.isError, true);
    assert.equal(parseToolJson(foreignDnc as never).code, "NOT_FOUND");

    await draftClient.client.close();
  });

  it("handles rate limits per token (60/min), CORS allow/deny/preflight, and 1MB request body limit", async () => {
    const { rawToken, token } = await createTokenInStore(store, userA, ["read"]);
    await mcpTokenRateLimiter.reset(token.id);
    const now = Date.now();
    for (let i = 0; i < 60; i++) {
      const check = await mcpTokenRateLimiter.check(token.id, now);
      assert.equal(check.allowed, true);
    }

    const { client, transport } = createInProcessClient({ rawToken, store });
    await client.connect(transport);
    const rateLimited = await client.callTool({
      name: "get_profile",
      arguments: {},
    });
    assert.equal(rateLimited.isError, true);
    const rlJson = parseToolJson(rateLimited as never);
    assert.equal(rlJson.code, "RATE_LIMITED");
    assert.ok(typeof rlJson.retryAfter === "number" && rlJson.retryAfter >= 1);
    await client.close();

    // CORS disallowed origin -> 403
    const denied = await handleMcpHttpRequest(
      new Request("http://127.0.0.1:3000/api/mcp", {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          Authorization: `Bearer ${rawToken}`,
        },
      }),
      { store }
    );
    assert.equal(denied.status, 403);

    // CORS allowed origin via MCP_ALLOWED_ORIGINS + OPTIONS preflight
    const prevOrigins = process.env.MCP_ALLOWED_ORIGINS;
    process.env.MCP_ALLOWED_ORIGINS = "https://claude.ai";
    try {
      const preflight = await handleMcpHttpRequest(
        new Request("http://127.0.0.1:3000/api/mcp", {
          method: "OPTIONS",
          headers: { Origin: "https://claude.ai" },
        }),
        { store }
      );
      assert.equal(preflight.status, 204);
      assert.equal(
        preflight.headers.get("access-control-allow-origin"),
        "https://claude.ai"
      );
      assert.equal(
        preflight.headers.get("access-control-expose-headers"),
        "Mcp-Session-Id"
      );
    } finally {
      if (prevOrigins === undefined) delete process.env.MCP_ALLOWED_ORIGINS;
      else process.env.MCP_ALLOWED_ORIGINS = prevOrigins;
    }

    // Body > 1 MB -> 413 JSON-RPC error
    const bigPayload = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_profile", arguments: { pad: "x".repeat(1_100_000) } },
    });
    const tooLarge = await handleMcpHttpRequest(
      new Request("http://127.0.0.1:3000/api/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: bigPayload,
      }),
      { store }
    );
    assert.equal(tooLarge.status, 413);
    const tlBody = (await tooLarge.json()) as {
      error?: { code?: number; message?: string };
    };
    assert.equal(tlBody.error?.code, -32000);
  });

  it("supports ask mode pending -> approve, auto mode, mid-batch daily cap, duplicate idempotencyKey, DNC, and revoked Gmail", async () => {
    const userSend = "mcp-send-user";
    const now = new Date().toISOString();
    const gmailCalls: Array<{ url: string; body: unknown }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      gmailCalls.push({ url, body: init?.body });
      return new Response(
        JSON.stringify({
          id: `gm-${gmailCalls.length}`,
          threadId: `th-${gmailCalls.length}`,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const prevSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "mcp-test-secret-32-bytes-minimum!!";
    try {
      const { encryptToken } = await import("@/lib/integrations/google");
      await store.saveIntegration(userSend, {
        id: "int-send-user",
        userId: userSend,
        provider: "google",
        grantedScopes: [
          "openid",
          "email",
          "https://www.googleapis.com/auth/gmail.send",
        ],
        accessTokenEncrypted: encryptToken(
          "fake-access-token",
          process.env.AUTH_SECRET
        ),
        refreshTokenEncrypted: encryptToken(
          "fake-refresh-token",
          process.env.AUTH_SECRET
        ),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        googleEmail: "sender@overlap.local",
        status: "connected",
        createdAt: now,
        updatedAt: now,
      });

      const mkDraft = async (id: string) => {
        const d: Draft = {
          id,
          userId: userSend,
          personId: "harshil-mathur",
          companyId: "razorpay",
          toEmail: "harshil@razorpay.com",
          subject: `Subject ${id}`,
          body: "Hi Harshil, thanks for building Razorpay.",
          status: "draft",
          generatedSentences: [
            {
              text: "Hi Harshil, thanks for building Razorpay.",
              factIds: [],
              neutral: true,
            },
          ],
          createdAt: now,
          updatedAt: now,
        };
        return store.saveDraft(userSend, d);
      };

      const dAsk = await mkDraft("d-ask-1");
      const dAuto1 = await mkDraft("d-auto-1");
      const dAuto2 = await mkDraft("d-auto-2");
      const dAuto3 = await mkDraft("d-auto-3");
      const dDnc = await mkDraft("d-dnc-1");

      const { rawToken } = await createTokenInStore(store, userSend, [
        "read",
        "draft",
        "send",
        "calendar",
      ]);

      // 1. Default "ask" mode -> creates pending send, no Gmail call
      const askClient = createInProcessClient({
        rawToken,
        store,
        fetchFn: fakeFetch,
        dailyCap: 2,
      });
      await askClient.client.connect(askClient.transport);

      const askRes = await askClient.client.callTool({
        name: "send_email",
        arguments: {
          draftId: dAsk.id,
          to: "founder1@example.com",
          idempotencyKey: "idem-ask-1",
        },
      });
      assert.equal(askRes.isError, undefined);
      const askJson = parseToolJson(askRes as never);
      assert.equal(askJson.status, "pending_approval");
      assert.ok(String(askJson.approveUrl).includes("/settings#agent-requests"));
      assert.equal(gmailCalls.length, 0);

      // Simulate human approval -> sends once
      const { sendDraftViaGmail } = await import("@/lib/email/send-service");
      const pending = await store.getPendingSend(
        userSend,
        String(askJson.pendingSendId)
      );
      assert.equal(pending?.status, "pending");
      const approveSend = await sendDraftViaGmail({
        userId: userSend,
        draftId: pending!.draftId,
        to: pending!.to,
        confirm: true,
        idempotencyKey: pending!.idempotencyKey!,
        origin: getRequestOrigin(new Request("http://127.0.0.1:3000/")),
        store,
        fetchFn: fakeFetch,
        dailyCap: 2,
      });
      assert.equal(approveSend.ok, true);
      assert.equal(gmailCalls.length, 1);

      // 2. Duplicate idempotencyKey -> duplicate: true, no 2nd Gmail call
      const dupRes = await askClient.client.callTool({
        name: "send_email",
        arguments: {
          draftId: dAsk.id,
          to: "founder1@example.com",
          idempotencyKey: "idem-ask-1",
        },
      });
      assert.equal(dupRes.isError, undefined);
      const dupJson = parseToolJson(dupRes as never);
      assert.equal(dupJson.duplicate, true);
      assert.equal(dupJson.status, "sent");
      assert.equal(gmailCalls.length, 1);

      // 3. Switch to "auto" mode -> sends immediately, cap 2 mid-batch
      await store.saveUserSettings(userSend, { agentMode: "auto" });

      const auto2 = await askClient.client.callTool({
        name: "send_email",
        arguments: {
          draftId: dAuto1.id,
          to: "founder2@example.com",
          idempotencyKey: "idem-auto-1",
        },
      });
      assert.equal(auto2.isError, undefined);
      assert.equal(parseToolJson(auto2 as never).status, "sent");
      assert.equal(gmailCalls.length, 2);

      // Cap=2 reached -> 3rd send fails with DAILY_CAP + resetAt
      const overCap = await askClient.client.callTool({
        name: "send_email",
        arguments: {
          draftId: dAuto2.id,
          to: "founder3@example.com",
          idempotencyKey: "idem-auto-2",
        },
      });
      assert.equal(overCap.isError, true);
      const overCapJson = parseToolJson(overCap as never);
      assert.equal(overCapJson.code, "DAILY_CAP");
      assert.ok(overCapJson.resetAt);
      assert.equal(gmailCalls.length, 2);

      // 4. DNC blocked
      await store.saveDoNotContact(userSend, {
        id: "dnc-send-1",
        userId: userSend,
        entry: "@blocked.example",
        kind: "domain",
        createdAt: now,
      });
      const dncRes = await askClient.client.callTool({
        name: "send_email",
        arguments: {
          draftId: dDnc.id,
          to: "ceo@blocked.example",
          idempotencyKey: "idem-dnc-1",
        },
      });
      assert.equal(dncRes.isError, true);
      assert.equal(parseToolJson(dncRes as never).code, "DO_NOT_CONTACT");

      // 5. Calendar not connected -> CALENDAR_NOT_CONNECTED with settingsUrl
      const calRes = await askClient.client.callTool({
        name: "list_calendar_events",
        arguments: {},
      });
      assert.equal(calRes.isError, true);
      const calJson = parseToolJson(calRes as never);
      assert.equal(calJson.code, "CALENDAR_NOT_CONNECTED");
      assert.ok(String(calJson.settingsUrl).endsWith("/settings"));

      // 6. Gmail revoked -> RECONNECT_REQUIRED with settingsUrl
      const currentInt = await store.getIntegration(userSend, "google");
      await store.saveIntegration(userSend, {
        ...currentInt!,
        status: "revoked",
      });
      const revokedClient = createInProcessClient({
        rawToken,
        store,
        fetchFn: fakeFetch,
        dailyCap: 10,
      });
      await revokedClient.client.connect(revokedClient.transport);
      const revokedSend = await revokedClient.client.callTool({
        name: "send_email",
        arguments: {
          draftId: dAuto3.id,
          to: "founder4@example.com",
          idempotencyKey: "idem-revoked-1",
        },
      });
      assert.equal(revokedSend.isError, true);
      const revJson = parseToolJson(revokedSend as never);
      assert.equal(revJson.code, "RECONNECT_REQUIRED");
      assert.ok(String(revJson.settingsUrl).endsWith("/settings"));

      await revokedClient.client.close();
      await askClient.client.close();
    } finally {
      if (prevSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prevSecret;
    }
  });

  it("exercises full Overlap workflow tools and token rotation", async () => {
    const { rawToken, token } = await createTokenInStore(store, userA, [
      "read",
      "draft",
      "send",
      "calendar",
    ]);
    await mcpTokenRateLimiter.reset(token.id);
    const { client, transport } = createInProcessClient({ rawToken, store });
    await client.connect(transport);

    const factsRes = await client.callTool({
      name: "update_profile_facts",
      arguments: { add: [{ kind: "skill", value: "Go" }] },
    });
    assert.equal(factsRes.isError, undefined);
    const factsJson = parseToolJson(factsRes as never);
    assert.equal((factsJson.added as unknown[]).length, 1);

    const founderRes = await client.callTool({
      name: "get_founder",
      arguments: { personId: "harshil-mathur" },
    });
    assert.equal(founderRes.isError, undefined);

    const companyRes = await client.callTool({
      name: "get_company",
      arguments: { companyId: "razorpay" },
    });
    assert.equal(companyRes.isError, undefined);

    const whyRes = await client.callTool({
      name: "why_this_founder",
      arguments: { personId: "harshil-mathur" },
    });
    assert.equal(whyRes.isError, undefined);

    const emailConf = await client.callTool({
      name: "find_email",
      arguments: { personId: "harshil-mathur" },
    });
    assert.equal(emailConf.isError, undefined);

    const createdDraft = await client.callTool({
      name: "create_draft",
      arguments: { personId: "harshil-mathur", tone: "warm" },
    });
    assert.equal(createdDraft.isError, undefined);
    const draftId = (parseToolJson(createdDraft as never).draft as { id: string }).id;

    const updatedDraft = await client.callTool({
      name: "update_draft",
      arguments: { draftId, subject: "Updated subject" },
    });
    assert.equal(updatedDraft.isError, undefined);

    const fc = await client.callTool({
      name: "fact_check_draft",
      arguments: { draftId },
    });
    assert.equal(fc.isError, undefined);

    const subj = await client.callTool({
      name: "suggest_subjects",
      arguments: { draftId },
    });
    assert.equal(subj.isError, undefined);
    assert.equal((parseToolJson(subj as never).subjects as unknown[]).length, 3);

    const rewrite = await client.callTool({
      name: "rewrite_sentence",
      arguments: {
        draftId,
        sentence: "I studied at IIT Bombay.",
        mode: "shorter",
      },
    });
    assert.equal(rewrite.isError, undefined);

    const listDrafts = await client.callTool({
      name: "list_drafts",
      arguments: { limit: 5 },
    });
    assert.equal(listDrafts.isError, undefined);

    const sendStatus = await client.callTool({
      name: "get_send_status",
      arguments: {},
    });
    assert.equal(sendStatus.isError, undefined);
    assert.equal(parseToolJson(sendStatus as never).agentMode, "ask");

    const moveSent = await client.callTool({
      name: "move_card",
      arguments: { draftId, column: "sent", note: "Sent manually" },
    });
    assert.equal(moveSent.isError, undefined);

    const followUp = await client.callTool({
      name: "write_follow_up",
      arguments: { draftId, day: 3 },
    });
    assert.equal(followUp.isError, undefined);

    const suggestReply = await client.callTool({
      name: "suggest_reply",
      arguments: { draftId, replyText: "Sure, let's chat next week." },
    });
    assert.equal(suggestReply.isError, undefined);

    const board = await client.callTool({
      name: "get_board",
      arguments: {},
    });
    assert.equal(board.isError, undefined);

    const pendingList = await client.callTool({
      name: "list_pending_sends",
      arguments: {},
    });
    assert.equal(pendingList.isError, undefined);

    const createdTask = await client.callTool({
      name: "create_task",
      arguments: { title: "Follow up manually", dueAt: "2026-12-22" },
    });
    assert.equal(createdTask.isError, undefined);
    const taskId = (parseToolJson(createdTask as never).task as { id: string }).id;

    const completedTask = await client.callTool({
      name: "complete_task",
      arguments: { taskId },
    });
    assert.equal(completedTask.isError, undefined);

    const addDnc = await client.callTool({
      name: "add_do_not_contact",
      arguments: { entry: "@skip.example", note: "Requested opt out" },
    });
    assert.equal(addDnc.isError, undefined);

    const rmDnc = await client.callTool({
      name: "remove_do_not_contact",
      arguments: { entry: "@skip.example" },
    });
    assert.equal(rmDnc.isError, undefined);

    await client.close();

    // Rotate revokes old token immediately
    await store.saveApiToken(userA, {
      ...token,
      revokedAt: new Date().toISOString(),
    });
    const oldAuthAfterRotate = await authenticateMcpBearerToken(
      `Bearer ${rawToken}`,
      store
    );
    assert.equal(oldAuthAfterRotate.ok, false);
    if (!oldAuthAfterRotate.ok) {
      assert.equal(oldAuthAfterRotate.reason, "mcp_auth_revoked");
    }
  });

  it("answers GET and DELETE with 405 Allow: POST, OPTIONS after 401 auth check", async () => {
    const { rawToken } = await createTokenInStore(store, userA, ["read"]);

    // Missing auth on GET / DELETE still returns 401 first
    for (const method of ["GET", "DELETE"] as const) {
      const unauth = await handleMcpHttpRequest(
        new Request("http://127.0.0.1:3000/api/mcp", {
          method,
          headers: { Accept: "text/event-stream" },
        }),
        { store }
      );
      assert.equal(unauth.status, 401);
      assert.equal(unauth.headers.get("www-authenticate"), 'Bearer realm="overlap"');
    }

    // Authenticated GET / DELETE immediately return 405 + Allow: POST, OPTIONS + JSON-RPC error
    for (const method of ["GET", "DELETE"] as const) {
      const res = await handleMcpHttpRequest(
        new Request("http://127.0.0.1:3000/api/mcp", {
          method,
          headers: {
            Authorization: `Bearer ${rawToken}`,
            Accept: "text/event-stream",
          },
        }),
        { store }
      );
      assert.equal(res.status, 405);
      assert.equal(res.headers.get("allow"), "POST, OPTIONS");
      const json = (await res.json()) as {
        jsonrpc?: string;
        error?: { code?: number; message?: string };
      };
      assert.equal(json.jsonrpc, "2.0");
      assert.equal(json.error?.code, -32000);
      assert.ok(json.error?.message);
    }
  });

  it("returns clean UNKNOWN_TOOL and prefix-free VALIDATION_ERROR without MCP error -32602", async () => {
    const { rawToken } = await createTokenInStore(store, userA, ["read"]);
    const { client, transport } = createInProcessClient({ rawToken, store });
    await client.connect(transport);

    const unknown = await client.callTool({
      name: "does_not_exist",
      arguments: {},
    });
    assert.equal(unknown.isError, true);
    const unknownJson = parseToolJson(unknown as never);
    assert.equal(unknownJson.code, "UNKNOWN_TOOL");
    assert.equal(unknownJson.message, "Unknown tool: does_not_exist");

    const badLimit = await client.callTool({
      name: "list_matches",
      arguments: { limit: 500 },
    });
    assert.equal(badLimit.isError, true);
    const badJson = parseToolJson(badLimit as never);
    assert.equal(badJson.code, "VALIDATION_ERROR");
    assert.ok(!String(badJson.message).includes("MCP error"));
    assert.ok(!String(badJson.message).includes("Input validation error"));
    assert.ok(!String(badJson.message).includes("Invalid arguments for tool"));
    assert.ok(String(badJson.message).includes("limit"));

    await client.close();
  });

  it("negotiates protocol versions 2025-03-26, 2025-06-18, 2025-11-25, and handles JSON-only or missing Accept", async () => {
    const { rawToken } = await createTokenInStore(store, userA, ["read"]);

    for (const [requested, expected] of [
      ["2025-03-26", "2025-03-26"],
      ["2025-06-18", "2025-06-18"],
      ["2025-11-25", "2025-11-25"],
      ["2099-01-01", "2025-11-25"],
    ] as const) {
      const res = await handleMcpHttpRequest(
        new Request("http://127.0.0.1:3000/api/mcp", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${rawToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: {
              protocolVersion: requested,
              capabilities: {},
              clientInfo: { name: "test", version: "1.0" },
            },
          }),
        }),
        { store }
      );
      assert.equal(res.status, 200);
      assert.ok(res.headers.get("content-type")?.includes("application/json"));
      const json = (await res.json()) as {
        result?: { protocolVersion?: string };
      };
      assert.equal(json.result?.protocolVersion, expected);
    }

    // Missing Accept header -> still succeeds with JSON response
    const missingAcceptRes = await handleMcpHttpRequest(
      new Request("http://127.0.0.1:3000/api/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "test", version: "1.0" },
          },
        }),
      }),
      { store }
    );
    assert.equal(missingAcceptRes.status, 200);
    assert.ok(
      missingAcceptRes.headers.get("content-type")?.includes("application/json")
    );
  });

  it("guards dev token expire helper and POST /api/dev/tokens/[id]/expire when ALLOW_DEV_LOGIN is off or NODE_ENV=production", async () => {
    const { POST: expireRoutePost } = await import(
      "@/app/api/dev/tokens/[id]/expire/route"
    );
    const { token } = await createTokenInStore(store, userA, ["read"]);

    const prevAllow = process.env.ALLOW_DEV_LOGIN;
    const prevNodeEnv = process.env.NODE_ENV;

    try {
      // Disabled when ALLOW_DEV_LOGIN !== "true"
      delete process.env.ALLOW_DEV_LOGIN;
      (process.env as Record<string, string | undefined>).NODE_ENV = "test";
      const resNoAllow = await expireRoutePost(
        new Request("http://127.0.0.1:3000/api/dev/tokens/x/expire", {
          method: "POST",
        }),
        { params: Promise.resolve({ id: token.id }) }
      );
      assert.equal(resNoAllow.status, 404);
      await assert.rejects(() => expireApiTokenForDev(userA, token.id, store));

      // Disabled when NODE_ENV === "production" even if ALLOW_DEV_LOGIN === "true"
      process.env.ALLOW_DEV_LOGIN = "true";
      (process.env as Record<string, string | undefined>).NODE_ENV =
        "production";
      const resProd = await expireRoutePost(
        new Request("http://127.0.0.1:3000/api/dev/tokens/x/expire", {
          method: "POST",
        }),
        { params: Promise.resolve({ id: token.id }) }
      );
      assert.equal(resProd.status, 404);
      await assert.rejects(() => expireApiTokenForDev(userA, token.id, store));

      // Works in non-production when ALLOW_DEV_LOGIN === "true"
      (process.env as Record<string, string | undefined>).NODE_ENV = "test";
      const expired = await expireApiTokenForDev(userA, token.id, store);
      assert.ok(expired);
      assert.ok(Date.parse(expired.expiresAt!) < Date.now());
    } finally {
      if (prevAllow === undefined) delete process.env.ALLOW_DEV_LOGIN;
      else process.env.ALLOW_DEV_LOGIN = prevAllow;
      (process.env as Record<string, string | undefined>).NODE_ENV =
        prevNodeEnv;
    }
  });

  it("covers live agy fixes end-to-end via MCP tools (city alias, board sentAt, follow-up guard+factCheck, duplicate status, calendar cleanup)", async () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevFake = env.OVERLAP_FAKE_GOOGLE;
    const prevSecret = env.AUTH_SECRET;
    env.NODE_ENV = "test";
    env.OVERLAP_FAKE_GOOGLE = "true";
    env.AUTH_SECRET = "mcp-live-fixes-secret-1234567890";

    const fakeModule = await import("@/lib/integrations/fake-google");
    const googleModule = await import("@/lib/integrations/google");
    const stateFile = path.join(tmpDir, "mcp-live-fake-google.json");
    await fakeModule.resetFakeGoogleState(stateFile);
    const fakeFetch = fakeModule.createFakeGoogleFetch(stateFile);

    const userLive = `mcp-live-${randomUUID()}`;
    try {
      await store.saveProfile(userLive, {
        id: userLive,
        userId: userLive,
        name: "",
        email: "live@overlap.local",
        headline: "Bengaluru",
        summary: "",
        skills: ["TypeScript", "Next.js"],
        targetSectors: ["Fintech", "Developer Tools"],
        targetCities: ["Bengaluru"],
        proofOfWork: "",
        cvFileName: null,
        updatedAt: new Date().toISOString(),
      });
      await store.replaceProfileFacts(userLive, [
        {
          id: "live-loc-1",
          userId: userLive,
          personId: null,
          companyId: null,
          label: "location",
          value: "Bengaluru",
          source: "answer",
          verified: true,
          createdAt: new Date().toISOString(),
        },
        {
          id: "live-skill-next",
          userId: userLive,
          personId: null,
          companyId: null,
          label: "skill",
          value: "Next.js",
          source: "cv",
          verified: true,
          createdAt: new Date().toISOString(),
        },
      ]);

      await googleModule.connectFakeGoogleFeature({
        userId: userLive,
        userEmail: "live@overlap.local",
        feature: "gmail",
        store,
      });
      await googleModule.connectFakeGoogleFeature({
        userId: userLive,
        userEmail: "live@overlap.local",
        feature: "calendar",
        store,
      });
      await store.saveUserSettings(userLive, {
        agentMode: "auto",
        autoCalendar: true,
      });

      const { rawToken } = await createTokenInStore(store, userLive, [
        "read",
        "draft",
        "send",
        "calendar",
      ]);

      const { client, transport } = createInProcessClient({
        rawToken,
        store,
        fetchFn: fakeFetch,
      });
      await client.connect(transport);

      // 1. City alias in list_matches
      const matchesBlr = await client.callTool({
        name: "list_matches",
        arguments: { city: "Bangalore", limit: 10 },
      });
      assert.equal(matchesBlr.isError, undefined);
      const blrJson = parseToolJson(matchesBlr as never);
      assert.ok((blrJson.total as number) > 0, "Bangalore alias must match Bengaluru");

      // 2. create_draft with empty profile name omits "Candidate"
      const createdRes = await client.callTool({
        name: "create_draft",
        arguments: { personId: "harshil-mathur", tone: "short" },
      });
      assert.equal(createdRes.isError, undefined);
      const createdDraft = parseToolJson(createdRes as never).draft as Draft;
      assert.equal(createdDraft.body.includes("Candidate"), false);

      // 3. write_follow_up on drafted fails cleanly with NOT_SENT
      const fuDrafted = await client.callTool({
        name: "write_follow_up",
        arguments: { draftId: createdDraft.id, day: 3 },
      });
      assert.equal(fuDrafted.isError, true);
      const fuDraftedJson = parseToolJson(fuDrafted as never);
      assert.equal(fuDraftedJson.code, "NOT_SENT");
      assert.equal(
        fuDraftedJson.message,
        "Send the first email before writing a follow-up."
      );

      // 4. send_email + duplicate replay includes status: "sent"
      const s1 = await client.callTool({
        name: "send_email",
        arguments: {
          draftId: createdDraft.id,
          to: "harshil@razorpay.com",
          idempotencyKey: "live-idem-1",
        },
      });
      assert.equal(s1.isError, undefined);
      const s1Json = parseToolJson(s1 as never);
      assert.equal(s1Json.status, "sent");
      assert.equal(s1Json.duplicate, false);

      const s2 = await client.callTool({
        name: "send_email",
        arguments: {
          draftId: createdDraft.id,
          to: "harshil@razorpay.com",
          idempotencyKey: "live-idem-1",
        },
      });
      assert.equal(s2.isError, undefined);
      const s2Json = parseToolJson(s2 as never);
      assert.equal(s2Json.status, "sent");
      assert.equal(s2Json.duplicate, true);
      assert.equal(s2Json.gmailMessageId, s1Json.gmailMessageId);

      // 5. write_follow_up on sent returns factCheck with no synthetic factIds
      const fuSent = await client.callTool({
        name: "write_follow_up",
        arguments: { draftId: createdDraft.id, day: 3 },
      });
      assert.equal(fuSent.isError, undefined);
      const fuSentJson = parseToolJson(fuSent as never);
      const fuFc = fuSentJson.factCheck as {
        allBacked: boolean;
        unsupportedCount: number;
        pillLabel: string;
        sentences: Array<{ factIds: string[] }>;
      };
      assert.equal(fuFc.allBacked, true);
      assert.equal(fuFc.unsupportedCount, 0);
      assert.ok(typeof fuFc.pillLabel === "string");
      const fuDraft = fuSentJson.followUpDraft as Draft;
      const fcCheck = await client.callTool({
        name: "fact_check_draft",
        arguments: { draftId: fuDraft.id },
      });
      assert.equal(parseToolJson(fcCheck as never).allBacked, true);

      // 6. Calendar events exist from autoCalendar -> complete one manually -> list_calendar_events excludes it
      const calBefore = parseToolJson(
        (await client.callTool({ name: "list_calendar_events", arguments: {} })) as never
      );
      const initialEvents = calBefore.items as Array<{ id: string; overlapTaskId: string | null }>;
      assert.equal(initialEvents.length, 2);

      const tasksRes = parseToolJson(
        (await client.callTool({ name: "list_tasks", arguments: { status: "open" } })) as never
      );
      const openTasks = tasksRes.items as Array<{ id: string; calendarEventId: string | null }>;
      assert.equal(openTasks.length, 2);

      const completed = parseToolJson(
        (await client.callTool({
          name: "complete_task",
          arguments: { taskId: openTasks[0]!.id },
        })) as never
      );
      const completedTask = completed.task as { status: string; calendarEventId: string | null };
      assert.equal(completedTask.status, "done");
      assert.equal(completedTask.calendarEventId, null);

      const calAfterComplete = parseToolJson(
        (await client.callTool({ name: "list_calendar_events", arguments: {} })) as never
      );
      assert.equal((calAfterComplete.items as unknown[]).length, 1);

      // 7. Auto-cancel remaining task on reply -> list_calendar_events becomes 0
      const simReply = await fakeModule.simulateFakeGoogleReply({
        threadId: String(s1Json.threadId),
        userId: userLive,
        from: "harshil@razorpay.com",
        stateFilePath: stateFile,
      });
      assert.equal(simReply.ok, true);

      const syncRes = await client.callTool({
        name: "sync_replies",
        arguments: {},
      });
      assert.equal(syncRes.isError, undefined);
      const calAfterReply = parseToolJson(
        (await client.callTool({ name: "list_calendar_events", arguments: {} })) as never
      );
      assert.equal((calAfterReply.items as unknown[]).length, 0);

      // 8. move_card sent -> drafted clears sentAt on board card
      const moveBack = await client.callTool({
        name: "move_card",
        arguments: { draftId: createdDraft.id, column: "drafted" },
      });
      assert.equal(moveBack.isError, undefined);
      const moveBoard = parseToolJson(moveBack as never).board as {
        columns: { drafted: Array<{ draftId: string; sentAt: string | null }> };
      };
      const movedCard = moveBoard.columns.drafted.find(
        (c) => c.draftId === createdDraft.id
      );
      assert.ok(movedCard);
      assert.equal(movedCard.sentAt, null);

      await client.close();
    } finally {
      if (prevAllow(prevNodeEnv)) env.NODE_ENV = prevNodeEnv;
      else delete env.NODE_ENV;
      if (prevFake !== undefined) env.OVERLAP_FAKE_GOOGLE = prevFake;
      else delete env.OVERLAP_FAKE_GOOGLE;
      if (prevSecret !== undefined) env.AUTH_SECRET = prevSecret;
      else delete env.AUTH_SECRET;
    }
  });

  it("guards write_follow_up on replied cards, aligns Day-7 nextFollowUpTask, and exercises rules-fallback rewrite_sentence & suggest_reply", async () => {
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevMeta = process.env.META_LLAMA_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.META_LLAMA_API_KEY;

    const userGuard = `mcp-guard-${randomUUID()}`;
    try {
      await store.saveProfile(userGuard, {
        id: userGuard,
        userId: userGuard,
        name: "Rohan Kulkarni",
        email: "rohan@overlap.local",
        headline: "IIT Roorkee · TypeScript",
        summary: "",
        skills: ["TypeScript"],
        targetSectors: ["Fintech"],
        targetCities: ["Bengaluru"],
        proofOfWork: "Built idempotent webhook retry queues in TypeScript.",
        cvFileName: null,
        updatedAt: new Date().toISOString(),
      });
      await store.replaceProfileFacts(userGuard, [
        {
          id: "g-edu",
          userId: userGuard,
          personId: null,
          companyId: null,
          label: "education",
          value: "IIT Roorkee",
          source: "cv",
          verified: true,
          createdAt: new Date().toISOString(),
        },
        {
          id: "g-skill",
          userId: userGuard,
          personId: null,
          companyId: null,
          label: "skill",
          value: "TypeScript",
          source: "cv",
          verified: true,
          createdAt: new Date().toISOString(),
        },
      ]);

      const { rawToken } = await createTokenInStore(store, userGuard, [
        "read",
        "draft",
        "send",
      ]);
      const { client, transport } = createInProcessClient({
        rawToken,
        store,
      });
      await client.connect(transport);

      const createdRes = await client.callTool({
        name: "create_draft",
        arguments: { personId: "harshil-mathur", tone: "short" },
      });
      assert.equal(createdRes.isError, undefined);
      const draftId = (parseToolJson(createdRes as never).draft as Draft).id;

      // 1. rules-fallback rewrite_sentence ("shorter") produces shorter text & valid present factIds
      const inputSentence = "I studied at IIT Roorkee.";
      const rewriteRes = await client.callTool({
        name: "rewrite_sentence",
        arguments: { draftId, sentence: inputSentence, mode: "shorter" },
      });
      assert.equal(rewriteRes.isError, undefined);
      const rewriteJson = parseToolJson(rewriteRes as never) as {
        engine: string;
        rewritten: string;
        factCheck: { allBacked: boolean; sentences: Array<{ factIds: string[] }> };
      };
      assert.equal(rewriteJson.engine, "rules");
      assert.ok(rewriteJson.rewritten.length < inputSentence.length);
      assert.equal(rewriteJson.factCheck.allBacked, true);
      assert.ok(
        rewriteJson.factCheck.sentences
          .flatMap((s) => s.factIds)
          .includes("user-fact-g-edu")
      );

      // 2. rules-fallback suggest_reply addresses founder question keywords
      const suggestRes = await client.callTool({
        name: "suggest_reply",
        arguments: {
          draftId,
          replyText:
            "Interesting note — what stack did you use for the retry queues, and is Thursday good?",
        },
      });
      assert.equal(suggestRes.isError, undefined);
      const suggestJson = parseToolJson(suggestRes as never) as {
        engine: string;
        body: string;
        factCheck: { allBacked: boolean };
      };
      assert.equal(suggestJson.engine, "rules");
      assert.equal(suggestJson.factCheck.allBacked, true);
      assert.ok(suggestJson.body.includes("Thursday"));
      assert.ok(suggestJson.body.toLowerCase().includes("retry queues"));
      assert.ok(suggestJson.body.includes("TypeScript"));

      // 3. Move to sent -> write Day-7 follow-up -> followUp.step 7 and nextFollowUpTask agree
      const moveSent = await client.callTool({
        name: "move_card",
        arguments: { draftId, column: "sent", note: "Sent directly" },
      });
      assert.equal(moveSent.isError, undefined);

      const fuDay7 = await client.callTool({
        name: "write_follow_up",
        arguments: { draftId, day: 7 },
      });
      assert.equal(fuDay7.isError, undefined);
      const fuDay7Json = parseToolJson(fuDay7 as never) as {
        board: {
          columns: {
            sent: Array<{
              draftId: string;
              followUp: { step: 3 | 7 } | null;
              nextFollowUpTask: { kind: string; title: string } | null;
            }>;
          };
        };
      };
      const sentCard = fuDay7Json.board.columns.sent.find(
        (c) => c.draftId === draftId
      );
      assert.equal(sentCard?.followUp?.step, 7);
      assert.equal(sentCard?.nextFollowUpTask?.kind, "followup_day7");

      // 4. Mark replied with note -> write_follow_up must refuse and keep latestNote intact
      const moveReplied = await client.callTool({
        name: "move_card",
        arguments: {
          draftId,
          column: "replied",
          note: "Founder replied on WhatsApp",
        },
      });
      assert.equal(moveReplied.isError, undefined);

      const fuReplied = await client.callTool({
        name: "write_follow_up",
        arguments: { draftId, day: 7 },
      });
      assert.equal(fuReplied.isError, true);
      const fuRepliedErr = parseToolJson(fuReplied as never) as {
        code: string;
        message: string;
      };
      assert.equal(fuRepliedErr.code, "ALREADY_REPLIED");
      assert.ok(fuRepliedErr.message.toLowerCase().includes("reply"));

      const boardAfter = parseToolJson(
        (await client.callTool({ name: "get_board", arguments: {} })) as never
      ) as {
        columns: {
          replied: Array<{ draftId: string; latestNote: string | null }>;
        };
      };
      const repliedCard = boardAfter.columns.replied.find(
        (c) => c.draftId === draftId
      );
      assert.equal(repliedCard?.latestNote, "Founder replied on WhatsApp");

      await client.close();
    } finally {
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      if (prevMeta !== undefined) process.env.META_LLAMA_API_KEY = prevMeta;
    }
  });
});

function prevAllow(val: string | undefined): val is string {
  return val !== undefined;
}
