import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { extractFromAnswers, extractFromText } from "../lib/extract";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "../lib/sample-cv";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  ""
);
const MATRIX_OUT = process.env.MATRIX_OUT?.trim() || "";

class CookieJar {
  private cookies = new Map<string, string>();

  ingest(response: Response) {
    const getSetCookie = (
      response.headers as unknown as { getSetCookie?: () => string[] }
    ).getSetCookie;
    const rawCookies =
      typeof getSetCookie === "function"
        ? getSetCookie.call(response.headers)
        : response.headers.get("set-cookie")
          ? [response.headers.get("set-cookie")!]
          : [];

    for (const header of rawCookies) {
      const pair = header.split(";")[0]?.trim();
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!value) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

async function fetchWithJar(
  jar: CookieJar,
  urlPath: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) {
    headers.set("cookie", cookieHeader);
  }
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...init,
    headers,
    redirect: init.redirect ?? "manual",
  });
  jar.ingest(res);
  return res;
}

async function signInDevUser(email: string): Promise<CookieJar> {
  const jar = new CookieJar();
  const csrfRes = await fetchWithJar(jar, "/api/auth/csrf");
  assert.equal(csrfRes.status, 200, "GET /api/auth/csrf must return 200");
  const csrfJson = (await csrfRes.json()) as { csrfToken?: string };
  assert.ok(csrfJson.csrfToken, "csrfToken must be present");

  const body = new URLSearchParams({
    csrfToken: csrfJson.csrfToken,
    email,
    callbackUrl: "/matches",
    json: "true",
  });

  const loginRes = await fetchWithJar(
    jar,
    "/api/auth/callback/dev-credentials",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }
  );
  assert.ok(
    loginRes.status === 200 || loginRes.status === 302,
    `Dev login failed with status ${loginRes.status}`
  );

  const sessionRes = await fetchWithJar(jar, "/api/auth/session");
  assert.equal(sessionRes.status, 200, "GET /api/auth/session must return 200");
  const session = (await sessionRes.json()) as {
    user?: { id?: string; email?: string };
  };
  assert.equal(
    session.user?.email,
    email.toLowerCase(),
    "Dev login must produce an authenticated session"
  );
  return jar;
}

async function saveSampleProfile(jar: CookieJar) {
  const facts = [
    ...extractFromText(SAMPLE_CV_TEXT),
    ...extractFromAnswers(SAMPLE_ANSWERS),
  ];
  const res = await fetchWithJar(jar, "/api/profile", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: SAMPLE_PROFILE_NAME,
      email: SAMPLE_PROFILE_EMAIL,
      cvText: SAMPLE_CV_TEXT,
      answers: SAMPLE_ANSWERS,
      facts,
    }),
  });
  assert.equal(res.status, 200, "PUT /api/profile must return 200");
}

async function connectFakeGoogle(jar: CookieJar, feature: "gmail" | "calendar") {
  const res = await fetchWithJar(
    jar,
    `/api/integrations/google/connect?feature=${feature}`
  );
  assert.equal(res.status, 307, `Connect ${feature} must return 307`);
  const loc = res.headers.get("location") ?? "";
  assert.ok(
    loc.includes(`connected=${feature}`),
    `Expected OVERLAP_FAKE_GOOGLE=true redirect for ${feature}, got: ${loc}`
  );
}

async function mintToken(
  jar: CookieJar,
  name: string,
  scopes: Array<"read" | "draft" | "send" | "calendar">,
  expiresInDays: 30 | 90 | null = 30
): Promise<{ id: string; rawToken: string; prefix: string }> {
  const res = await fetchWithJar(jar, "/api/tokens", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, scopes, expiresInDays }),
  });
  assert.equal(res.status, 201, `POST /api/tokens failed (${res.status})`);
  const json = (await res.json()) as {
    token: { id: string; prefix: string };
    rawToken: string;
  };
  return {
    id: json.token.id,
    prefix: json.token.prefix,
    rawToken: json.rawToken,
  };
}

async function mcpJsonRpc(
  rawToken: string | null,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<Response> {
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json",
    ...extraHeaders,
  });
  if (rawToken !== null) {
    headers.set("authorization", `Bearer ${rawToken}`);
  }
  return fetch(`${BASE_URL}/api/mcp`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function mcpCallToolHttp(
  rawToken: string,
  name: string,
  args: Record<string, unknown> = {},
  id: number | string = 1
): Promise<{
  status: number;
  isError: boolean;
  data: Record<string, unknown>;
}> {
  const res = await mcpJsonRpc(rawToken, {
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, arguments: args },
  });
  const json = (await res.json()) as {
    result?: {
      isError?: boolean;
      content?: Array<{ type: string; text?: string }>;
      structuredContent?: Record<string, unknown>;
    };
    error?: { code?: number; message?: string };
  };
  if (json.error) {
    return {
      status: res.status,
      isError: true,
      data: json.error as unknown as Record<string, unknown>,
    };
  }
  const text = json.result?.content?.[0]?.text ?? "{}";
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = { rawText: text };
  }
  return {
    status: res.status,
    isError: Boolean(json.result?.isError),
    data: parsed,
  };
}

interface MatrixRow {
  caseName: string;
  expected: string;
  actual: string;
  pass: boolean;
}

function escapePipe(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function formatMatrixMarkdown(rows: MatrixRow[]): string {
  const lines = [
    "| case | expected | actual | pass |",
    "| --- | --- | --- | --- |",
  ];
  for (const row of rows) {
    lines.push(
      `| ${escapePipe(row.caseName)} | ${escapePipe(row.expected)} | ${escapePipe(row.actual)} | ${row.pass ? "PASS" : "FAIL"} |`
    );
  }
  return lines.join("\n") + "\n";
}

async function runCase(
  rows: MatrixRow[],
  caseName: string,
  expected: string,
  fn: () => Promise<string>
) {
  try {
    const actual = await fn();
    rows.push({ caseName, expected, actual, pass: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    rows.push({ caseName, expected, actual: `ERROR: ${message}`, pass: false });
  }
}

async function main() {
  const rows: MatrixRow[] = [];
  const suffix = Date.now();
  const baseOrigin = new URL(BASE_URL).origin;

  const jarA = await signInDevUser(`matrix-a-${suffix}@overlap.local`);
  const jarB = await signInDevUser(`matrix-b-${suffix}@overlap.local`);
  await saveSampleProfile(jarA);
  await saveSampleProfile(jarB);
  await connectFakeGoogle(jarA, "gmail");
  await connectFakeGoogle(jarA, "calendar");
  await connectFakeGoogle(jarB, "gmail");
  await connectFakeGoogle(jarB, "calendar");

  const tokAFull = await mintToken(jarA, `Matrix A Full ${suffix}`, [
    "read",
    "draft",
    "send",
    "calendar",
  ]);
  const tokBFull = await mintToken(jarB, `Matrix B Full ${suffix}`, [
    "read",
    "draft",
    "send",
    "calendar",
  ]);

  // 1. missing token 401
  await runCase(
    rows,
    "1. Missing token",
    '401 + WWW-Authenticate: Bearer realm="overlap"',
    async () => {
      const resPost = await mcpJsonRpc(null, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      const resGet = await fetch(`${BASE_URL}/api/mcp`, {
        method: "GET",
        headers: { accept: "text/event-stream" },
      });
      assert.equal(resPost.status, 401);
      assert.equal(resGet.status, 401);
      assert.equal(
        resPost.headers.get("www-authenticate"),
        'Bearer realm="overlap"'
      );
      return `POST ${resPost.status}, GET ${resGet.status}, realm-only`;
    }
  );

  // 2. malformed (Bearer abc, Basic) 401
  await runCase(
    rows,
    "2. Malformed Authorization",
    '401 + error="invalid_token" for Bearer abc & Basic',
    async () => {
      const resBearer = await fetch(`${BASE_URL}/api/mcp`, {
        method: "POST",
        headers: {
          authorization: "Bearer abc",
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      });
      const resBasic = await fetch(`${BASE_URL}/api/mcp`, {
        method: "POST",
        headers: {
          authorization: "Basic dXNlcjpwYXNz",
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      });
      assert.equal(resBearer.status, 401);
      assert.equal(resBasic.status, 401);
      assert.equal(
        resBearer.headers.get("www-authenticate"),
        'Bearer realm="overlap", error="invalid_token"'
      );
      assert.equal(
        resBasic.headers.get("www-authenticate"),
        'Bearer realm="overlap", error="invalid_token"'
      );
      return `Bearer abc=${resBearer.status}, Basic=${resBasic.status}`;
    }
  );

  // 3. unknown ovl_ token 401
  await runCase(
    rows,
    "3. Unknown ovl_ token",
    '401 + error="invalid_token"',
    async () => {
      const unknownTok = `ovl_${"x".repeat(43)}`;
      const res = await mcpJsonRpc(unknownTok, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      assert.equal(res.status, 401);
      assert.equal(
        res.headers.get("www-authenticate"),
        'Bearer realm="overlap", error="invalid_token"'
      );
      return `status=${res.status}, invalid_token header`;
    }
  );

  // 4. expired token 401
  await runCase(
    rows,
    "4. Expired token",
    "401 after POST /api/dev/tokens/[id]/expire",
    async () => {
      const tempTok = await mintToken(jarA, `Expire Me ${suffix}`, ["read"]);
      const expRes = await fetchWithJar(
        jarA,
        `/api/dev/tokens/${tempTok.id}/expire`,
        { method: "POST" }
      );
      assert.equal(expRes.status, 200, "Dev expire endpoint must return 200");
      const mcpRes = await mcpJsonRpc(tempTok.rawToken, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      assert.equal(mcpRes.status, 401);
      assert.equal(
        mcpRes.headers.get("www-authenticate"),
        'Bearer realm="overlap", error="invalid_token"'
      );
      return `expire=${expRes.status}, mcp=${mcpRes.status}`;
    }
  );

  // 5. revoked token 401
  await runCase(
    rows,
    "5. Revoked token",
    "401 after DELETE /api/tokens/[id]",
    async () => {
      const tempTok = await mintToken(jarA, `Revoke Me ${suffix}`, ["read"]);
      const delRes = await fetchWithJar(jarA, `/api/tokens/${tempTok.id}`, {
        method: "DELETE",
      });
      assert.equal(delRes.status, 200);
      const mcpRes = await mcpJsonRpc(tempTok.rawToken, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      assert.equal(mcpRes.status, 401);
      assert.equal(
        mcpRes.headers.get("www-authenticate"),
        'Bearer realm="overlap", error="invalid_token"'
      );
      return `revoke=${delRes.status}, mcp=${mcpRes.status}`;
    }
  );

  // 6. rotate: old token 401, new token 200, new shown once (GET list never contains raw)
  await runCase(
    rows,
    "6. Rotate token",
    "old=401, new=200, GET /api/tokens omits rawToken & hash",
    async () => {
      const orig = await mintToken(jarA, `Rotate Me ${suffix}`, ["read"]);
      const rotRes = await fetchWithJar(
        jarA,
        `/api/tokens/${orig.id}/rotate`,
        { method: "POST" }
      );
      assert.equal(rotRes.status, 200);
      const rotJson = (await rotRes.json()) as {
        token: { id: string };
        rawToken: string;
      };
      assert.ok(rotJson.rawToken.startsWith("ovl_"));
      assert.notEqual(rotJson.rawToken, orig.rawToken);

      const oldRes = await mcpJsonRpc(orig.rawToken, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      assert.equal(oldRes.status, 401);

      const newRes = await mcpJsonRpc(rotJson.rawToken, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      });
      assert.equal(newRes.status, 200);

      const listRes = await fetchWithJar(jarA, "/api/tokens");
      assert.equal(listRes.status, 200);
      const listText = await listRes.text();
      assert.ok(!listText.includes(orig.rawToken));
      assert.ok(!listText.includes(rotJson.rawToken));
      const listJson = JSON.parse(listText) as {
        tokens: Array<Record<string, unknown>>;
      };
      for (const item of listJson.tokens) {
        assert.equal("rawToken" in item, false);
        assert.equal("hash" in item, false);
      }
      // Clean up rotated token so User A's active token count stays low
      await fetchWithJar(jarA, `/api/tokens/${rotJson.token.id}`, {
        method: "DELETE",
      });
      return `old=${oldRes.status}, new=${newRes.status}, raw hidden in list`;
    }
  );

  // 7. 11th active token -> 4xx limit
  await runCase(
    rows,
    "7. Active token cap (11th -> 4xx)",
    "10 active allowed, 11th returns 400 TOKEN_LIMIT_REACHED",
    async () => {
      const jarCapTok = await signInDevUser(
        `matrix-tokcap-${suffix}@overlap.local`
      );
      for (let i = 1; i <= 10; i++) {
        await mintToken(jarCapTok, `Cap ${i}`, ["read"]);
      }
      const eleventh = await fetchWithJar(jarCapTok, "/api/tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Cap 11",
          scopes: ["read"],
          expiresInDays: 30,
        }),
      });
      assert.ok(eleventh.status >= 400 && eleventh.status < 500);
      const errJson = (await eleventh.json()) as { error?: { code?: string } };
      assert.equal(errJson.error?.code, "TOKEN_LIMIT_REACHED");
      return `11th status=${eleventh.status} (${errJson.error?.code})`;
    }
  );

  // 8. scope enforcement
  await runCase(
    rows,
    "8. Scope enforcement",
    "read-only -> create_draft FORBIDDEN_SCOPE; draft-only -> send_email FORBIDDEN_SCOPE",
    async () => {
      const readOnly = await mintToken(jarA, `ReadOnly ${suffix}`, ["read"]);
      const draftNoSend = await mintToken(jarA, `NoSend ${suffix}`, [
        "read",
        "draft",
      ]);

      const r1 = await mcpCallToolHttp(readOnly.rawToken, "create_draft", {
        personId: "harshil-mathur",
      });
      assert.equal(r1.isError, true);
      assert.equal(r1.data.code, "FORBIDDEN_SCOPE");

      const r2 = await mcpCallToolHttp(draftNoSend.rawToken, "send_email", {
        draftId: "missing-draft",
        to: "founder@example.com",
        idempotencyKey: `scope-${suffix}`,
      });
      assert.equal(r2.isError, true);
      assert.equal(r2.data.code, "FORBIDDEN_SCOPE");

      await fetchWithJar(jarA, `/api/tokens/${readOnly.id}`, {
        method: "DELETE",
      });
      await fetchWithJar(jarA, `/api/tokens/${draftNoSend.id}`, {
        method: "DELETE",
      });
      return `create_draft=${r1.data.code}, send_email=${r2.data.code}`;
    }
  );

  // Create B's resources for cross-tenant test (9)
  const bDraftRes = await mcpCallToolHttp(tokBFull.rawToken, "create_draft", {
    personId: "harshil-mathur",
    tone: "short",
  });
  assert.equal(bDraftRes.isError, false);
  const bDraft = bDraftRes.data.draft as { id: string; subject: string };

  const bTaskRes = await mcpCallToolHttp(tokBFull.rawToken, "create_task", {
    title: "B private task",
    dueAt: "2026-12-25",
  });
  assert.equal(bTaskRes.isError, false);
  const bTask = bTaskRes.data.task as { id: string; status: string };

  const bDncRes = await mcpCallToolHttp(
    tokBFull.rawToken,
    "add_do_not_contact",
    { entry: `b-only-${suffix}@example.com` }
  );
  assert.equal(bDncRes.isError, false);
  const bDnc = bDncRes.data.entry as { id: string; entry: string };

  // 9. cross-tenant isolation + userId arg injection
  await runCase(
    rows,
    "9. Cross-tenant isolation",
    "A gets NOT_FOUND on B ids; userId arg ignored/rejected; B unchanged",
    async () => {
      const getD = await mcpCallToolHttp(tokAFull.rawToken, "get_draft", {
        draftId: bDraft.id,
      });
      assert.equal(getD.isError, true);
      assert.equal(getD.data.code, "NOT_FOUND");

      const updD = await mcpCallToolHttp(tokAFull.rawToken, "update_draft", {
        draftId: bDraft.id,
        subject: "Hacked",
      });
      assert.equal(updD.isError, true);
      assert.equal(updD.data.code, "NOT_FOUND");

      const sendD = await mcpCallToolHttp(tokAFull.rawToken, "send_email", {
        draftId: bDraft.id,
        to: "harshil@razorpay.com",
        idempotencyKey: `xt-${suffix}`,
      });
      assert.equal(sendD.isError, true);
      assert.equal(sendD.data.code, "NOT_FOUND");

      const compT = await mcpCallToolHttp(tokAFull.rawToken, "complete_task", {
        taskId: bTask.id,
      });
      assert.equal(compT.isError, true);
      assert.equal(compT.data.code, "NOT_FOUND");

      const rmDnc = await mcpCallToolHttp(
        tokAFull.rawToken,
        "remove_do_not_contact",
        { entry: bDnc.id }
      );
      assert.equal(rmDnc.isError, true);
      assert.equal(rmDnc.data.code, "NOT_FOUND");

      // Attempt userId argument injection
      const inj = await mcpCallToolHttp(tokAFull.rawToken, "get_draft", {
        draftId: bDraft.id,
        userId: "victim-user-b",
      });
      assert.equal(inj.isError, true);
      assert.ok(
        inj.data.code === "NOT_FOUND" || inj.data.code === "VALIDATION_ERROR"
      );

      // Verify B's data unchanged
      const bCheckDraft = await mcpCallToolHttp(tokBFull.rawToken, "get_draft", {
        draftId: bDraft.id,
      });
      assert.equal(
        (bCheckDraft.data.draft as { subject: string }).subject,
        bDraft.subject
      );
      const bTasks = await mcpCallToolHttp(tokBFull.rawToken, "list_tasks", {});
      const stillOpen = (bTasks.data.items as Array<{ id: string; status: string }>).find(
        (t) => t.id === bTask.id
      );
      assert.equal(stillOpen?.status, "open");
      const bDncs = await mcpCallToolHttp(
        tokBFull.rawToken,
        "list_do_not_contact",
        {}
      );
      assert.ok(
        (bDncs.data.items as Array<{ id: string }>).some((e) => e.id === bDnc.id)
      );

      return "all 5 ops=NOT_FOUND, userId arg ineffective, B unchanged";
    }
  );

  // 10. rate limit >60 calls/min on one token -> RATE_LIMITED with retryAfter, other token unaffected
  await runCase(
    rows,
    "10. Token rate limit (60/min)",
    "61st call RATE_LIMITED + retryAfter; sibling token ok",
    async () => {
      const rlTok1 = await mintToken(jarA, `RL1 ${suffix}`, ["read"]);
      const rlTok2 = await mintToken(jarA, `RL2 ${suffix}`, ["read"]);
      for (let i = 0; i < 60; i++) {
        const res = await mcpCallToolHttp(rlTok1.rawToken, "get_send_status", {}, i + 1);
        assert.equal(res.isError, false, `Call ${i + 1} failed unexpectedly`);
      }
      const over = await mcpCallToolHttp(rlTok1.rawToken, "get_send_status", {}, 61);
      assert.equal(over.isError, true);
      assert.equal(over.data.code, "RATE_LIMITED");
      assert.ok(typeof over.data.retryAfter === "number" && over.data.retryAfter >= 1);

      const other = await mcpCallToolHttp(rlTok2.rawToken, "get_send_status", {}, 1);
      assert.equal(other.isError, false);

      await fetchWithJar(jarA, `/api/tokens/${rlTok1.id}`, { method: "DELETE" });
      await fetchWithJar(jarA, `/api/tokens/${rlTok2.id}`, { method: "DELETE" });
      return `61st=${over.data.code} (retryAfter=${over.data.retryAfter}), other=ok`;
    }
  );

  // 11. ask mode: send_email -> pending_approval, approve -> sent once; reject path
  await runCase(
    rows,
    "11. Ask mode approve & reject",
    "pending_approval (no send), approve -> sent, reject -> rejected",
    async () => {
      const dApproveRes = await mcpCallToolHttp(tokAFull.rawToken, "create_draft", {
        personId: "harshil-mathur",
        tone: "short",
      });
      const dApprove = dApproveRes.data.draft as { id: string };
      const dRejectRes = await mcpCallToolHttp(tokAFull.rawToken, "create_draft", {
        personId: "shashank-kumar",
        tone: "short",
      });
      const dReject = dRejectRes.data.draft as { id: string };

      const beforeStatus = await mcpCallToolHttp(tokAFull.rawToken, "get_send_status");
      const usedBefore = Number(beforeStatus.data.used);

      const q1 = await mcpCallToolHttp(tokAFull.rawToken, "send_email", {
        draftId: dApprove.id,
        to: "harshil@razorpay.com",
        idempotencyKey: `ask-approve-${suffix}`,
      });
      assert.equal(q1.isError, false);
      assert.equal(q1.data.status, "pending_approval");
      const pendingId1 = String(q1.data.pendingSendId);

      const afterQueueStatus = await mcpCallToolHttp(tokAFull.rawToken, "get_send_status");
      assert.equal(Number(afterQueueStatus.data.used), usedBefore);

      const appRes = await fetchWithJar(
        jarA,
        `/api/agent-requests/${pendingId1}/approve`,
        { method: "POST" }
      );
      assert.equal(appRes.status, 200);
      const appJson = (await appRes.json()) as { request: { status: string } };
      assert.equal(appJson.request.status, "sent");

      const afterApproveStatus = await mcpCallToolHttp(tokAFull.rawToken, "get_send_status");
      assert.equal(Number(afterApproveStatus.data.used), usedBefore + 1);

      const q2 = await mcpCallToolHttp(tokAFull.rawToken, "send_email", {
        draftId: dReject.id,
        to: "shashank@razorpay.com",
        idempotencyKey: `ask-reject-${suffix}`,
      });
      assert.equal(q2.isError, false);
      assert.equal(q2.data.status, "pending_approval");
      const pendingId2 = String(q2.data.pendingSendId);

      const rejRes = await fetchWithJar(
        jarA,
        `/api/agent-requests/${pendingId2}/reject`,
        { method: "POST" }
      );
      assert.equal(rejRes.status, 200);
      const rejJson = (await rejRes.json()) as { request: { status: string } };
      assert.equal(rejJson.request.status, "rejected");

      const afterRejectStatus = await mcpCallToolHttp(tokAFull.rawToken, "get_send_status");
      assert.equal(Number(afterRejectStatus.data.used), usedBefore + 1);
      return `approve=${appJson.request.status}, reject=${rejJson.request.status}, used +1`;
    }
  );

  // 12. auto mode + idempotencyKey deduplication
  await runCase(
    rows,
    "12. Auto mode & idempotency",
    "send_email sends; repeat idempotencyKey -> duplicate:true, +0 sends",
    async () => {
      const patchRes = await fetchWithJar(jarA, "/api/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentMode: "auto" }),
      });
      assert.equal(patchRes.status, 200);

      const dRes = await mcpCallToolHttp(tokAFull.rawToken, "create_draft", {
        personId: "harshil-mathur",
        tone: "short",
      });
      assert.equal(dRes.isError, false, "create_draft must succeed");
      const draft = dRes.data.draft as { id: string };

      const before = Number((await mcpCallToolHttp(tokAFull.rawToken, "get_send_status")).data.used);
      const idemKey = `auto-idem-${suffix}`;
      const s1 = await mcpCallToolHttp(tokAFull.rawToken, "send_email", {
        draftId: draft.id,
        to: "kunal@cred.club",
        idempotencyKey: idemKey,
      });
      assert.equal(s1.isError, false);
      assert.equal(s1.data.status, "sent");
      assert.equal(s1.data.duplicate, false);

      const after1 = Number((await mcpCallToolHttp(tokAFull.rawToken, "get_send_status")).data.used);
      assert.equal(after1, before + 1);

      const s2 = await mcpCallToolHttp(tokAFull.rawToken, "send_email", {
        draftId: draft.id,
        to: "kunal@cred.club",
        idempotencyKey: idemKey,
      });
      assert.equal(s2.isError, false);
      assert.equal(s2.data.duplicate, true);

      const after2 = Number((await mcpCallToolHttp(tokAFull.rawToken, "get_send_status")).data.used);
      assert.equal(after2, after1);
      return `1st=sent, 2nd=duplicate:true, used=${after2}`;
    }
  );

  // 13. daily cap mid-batch (cap 3): sends 1..3 ok, 4th DAILY_CAP with resetAt
  await runCase(
    rows,
    "13. Daily cap mid-batch (cap 3)",
    "sends 1..3 ok, 4th DAILY_CAP with resetAt",
    async () => {
      const jarCap = await signInDevUser(`matrix-cap-${suffix}@overlap.local`);
      await saveSampleProfile(jarCap);
      await connectFakeGoogle(jarCap, "gmail");
      await fetchWithJar(jarCap, "/api/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentMode: "auto" }),
      });
      const tokCap = await mintToken(jarCap, `CapTok ${suffix}`, [
        "read",
        "draft",
        "send",
      ]);

      const status = await mcpCallToolHttp(tokCap.rawToken, "get_send_status");
      const cap = Number(status.data.cap);
      assert.equal(cap, 3, `Expected GMAIL_DAILY_CAP=3, got ${cap}`);

      for (let i = 1; i <= cap; i++) {
        const dRes = await mcpCallToolHttp(tokCap.rawToken, "create_draft", {
          personId: "harshil-mathur",
          tone: "short",
        });
        const d = dRes.data.draft as { id: string };
        const sRes = await mcpCallToolHttp(tokCap.rawToken, "send_email", {
          draftId: d.id,
          to: `cap-${i}-${suffix}@example.com`,
          idempotencyKey: `cap-send-${i}-${suffix}`,
        });
        assert.equal(sRes.isError, false, `Send ${i} should succeed`);
        assert.equal(sRes.data.status, "sent");
      }

      const d4Res = await mcpCallToolHttp(tokCap.rawToken, "create_draft", {
        personId: "harshil-mathur",
        tone: "short",
      });
      const d4 = d4Res.data.draft as { id: string };
      const overRes = await mcpCallToolHttp(tokCap.rawToken, "send_email", {
        draftId: d4.id,
        to: `cap-4-${suffix}@example.com`,
        idempotencyKey: `cap-send-4-${suffix}`,
      });
      assert.equal(overRes.isError, true);
      assert.equal(overRes.data.code, "DAILY_CAP");
      assert.ok(typeof overRes.data.resetAt === "string" && overRes.data.resetAt.length > 0);
      return `1..3=sent, 4th=${overRes.data.code} (resetAt present)`;
    }
  );

  // 14. DNC: entry and domain blocks send_email with DNC code
  await runCase(
    rows,
    "14. DNC email & domain block",
    "email & @domain block send_email with DO_NOT_CONTACT",
    async () => {
      const emailRule = `blocked-a-${suffix}@example.com`;
      const domainRule = `@blocked-dom-${suffix}.example`;

      const addE = await mcpCallToolHttp(tokAFull.rawToken, "add_do_not_contact", {
        entry: emailRule,
      });
      assert.equal(addE.isError, false);
      const addD = await mcpCallToolHttp(tokAFull.rawToken, "add_do_not_contact", {
        entry: domainRule,
      });
      assert.equal(addD.isError, false);

      const dRes = await mcpCallToolHttp(tokAFull.rawToken, "create_draft", {
        personId: "harshil-mathur",
        tone: "short",
      });
      const d = dRes.data.draft as { id: string };

      const hitE = await mcpCallToolHttp(tokAFull.rawToken, "send_email", {
        draftId: d.id,
        to: emailRule,
        idempotencyKey: `dnc-e-${suffix}`,
      });
      assert.equal(hitE.isError, true);
      assert.equal(hitE.data.code, "DO_NOT_CONTACT");

      const hitD = await mcpCallToolHttp(tokAFull.rawToken, "send_email", {
        draftId: d.id,
        to: `founder@blocked-dom-${suffix}.example`,
        idempotencyKey: `dnc-d-${suffix}`,
      });
      assert.equal(hitD.isError, true);
      assert.equal(hitD.data.code, "DO_NOT_CONTACT");

      return `email=${hitE.data.code}, domain=${hitD.data.code}`;
    }
  );

  // 15. Gmail & Calendar disconnected
  await runCase(
    rows,
    "15. Disconnected Gmail & Calendar",
    "GMAIL_NOT_CONNECTED/RECONNECT_REQUIRED + settingsUrl; CALENDAR_NOT_CONNECTED",
    async () => {
      const jarDisc = await signInDevUser(`matrix-disc-${suffix}@overlap.local`);
      await saveSampleProfile(jarDisc);
      await fetchWithJar(jarDisc, "/api/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentMode: "auto" }),
      });
      const tokDisc = await mintToken(jarDisc, `DiscTok ${suffix}`, [
        "read",
        "draft",
        "send",
        "calendar",
      ]);

      const dRes = await mcpCallToolHttp(tokDisc.rawToken, "create_draft", {
        personId: "harshil-mathur",
        tone: "short",
      });
      const d = dRes.data.draft as { id: string };

      const gmailNoConn = await mcpCallToolHttp(tokDisc.rawToken, "send_email", {
        draftId: d.id,
        to: "founder@example.com",
        idempotencyKey: `disc-g-${suffix}`,
      });
      assert.equal(gmailNoConn.isError, true);
      assert.ok(
        gmailNoConn.data.code === "GMAIL_NOT_CONNECTED" ||
          gmailNoConn.data.code === "RECONNECT_REQUIRED"
      );
      assert.ok(String(gmailNoConn.data.settingsUrl).endsWith("/settings"));

      const calNoConn = await mcpCallToolHttp(
        tokDisc.rawToken,
        "list_calendar_events",
        {}
      );
      assert.equal(calNoConn.isError, true);
      assert.equal(calNoConn.data.code, "CALENDAR_NOT_CONNECTED");
      assert.ok(String(calNoConn.data.settingsUrl).endsWith("/settings"));

      return `gmail=${gmailNoConn.data.code}, cal=${calNoConn.data.code}`;
    }
  );

  // 16. bad inputs & unknown tool -> clean errors, no SDK prefix or stack
  await runCase(
    rows,
    "16. Bad inputs & unknown tool",
    "VALIDATION_ERROR (no SDK prefix/stack) + UNKNOWN_TOOL",
    async () => {
      const dRes = await mcpCallToolHttp(tokAFull.rawToken, "create_draft", {
        personId: "harshil-mathur",
      });
      const draftId = (dRes.data.draft as { id: string }).id;

      const badCases: Array<{
        tool: string;
        args: Record<string, unknown>;
        expectField: string;
      }> = [
        { tool: "list_matches", args: { limit: "bad" }, expectField: "limit" },
        {
          tool: "create_draft",
          args: { personId: "harshil-mathur", tone: "silly" },
          expectField: "tone",
        },
        { tool: "list_matches", args: { limit: 500 }, expectField: "limit" },
        { tool: "create_draft", args: { personId: "" }, expectField: "personId" },
        {
          tool: "update_draft",
          args: { draftId, body: "x".repeat(10_001) },
          expectField: "body",
        },
      ];

      for (const tc of badCases) {
        const res = await mcpCallToolHttp(tokAFull.rawToken, tc.tool, tc.args);
        assert.equal(res.isError, true, `${tc.tool} must error`);
        assert.equal(res.data.code, "VALIDATION_ERROR");
        const msg = String(res.data.message);
        assert.ok(!msg.includes("MCP error"), `Unexpected SDK prefix: ${msg}`);
        assert.ok(!msg.includes("\n    at "), `Unexpected stack trace: ${msg}`);
        assert.ok(
          msg.includes(tc.expectField),
          `Expected field "${tc.expectField}" in "${msg}"`
        );
      }

      const unknown = await mcpCallToolHttp(
        tokAFull.rawToken,
        "nonexistent_matrix_tool",
        {}
      );
      assert.equal(unknown.isError, true);
      assert.equal(unknown.data.code, "UNKNOWN_TOOL");
      assert.equal(unknown.data.message, "Unknown tool: nonexistent_matrix_tool");
      return "5 bad inputs=VALIDATION_ERROR (clean), unknown=UNKNOWN_TOOL";
    }
  );

  // 17. empty results ([]) for new user lists
  await runCase(
    rows,
    "17. Empty lists for new user",
    "[] items for drafts, tasks, pending sends, DNC",
    async () => {
      const jarEmpty = await signInDevUser(`matrix-empty-${suffix}@overlap.local`);
      const tokEmpty = await mintToken(jarEmpty, `EmptyTok ${suffix}`, ["read"]);
      for (const tool of [
        "list_drafts",
        "list_tasks",
        "list_pending_sends",
        "list_do_not_contact",
      ]) {
        const res = await mcpCallToolHttp(tokEmpty.rawToken, tool, {});
        assert.equal(res.isError, false, `${tool} failed`);
        assert.deepEqual(res.data.items, []);
        assert.equal(res.data.total, 0);
      }
      return "all 4 list tools returned []";
    }
  );

  // 18. large: list_matches pagination walks all pages without dupes, limit cap 50
  await runCase(
    rows,
    "18. Pagination & limit cap 50",
    "list_matches walks all pages without dupes, max 50/page",
    async () => {
      const seenIds = new Set<string>();
      let cursor: string | undefined;
      let pages = 0;
      let reportedTotal = -1;

      do {
        const res = await mcpCallToolHttp(tokAFull.rawToken, "list_matches", {
          limit: 50,
          ...(cursor ? { cursor } : {}),
        });
        assert.equal(res.isError, false);
        const items = res.data.items as Array<{ person: { id: string } }>;
        assert.ok(items.length <= 50);
        reportedTotal = Number(res.data.total);
        for (const item of items) {
          assert.equal(
            seenIds.has(item.person.id),
            false,
            `Duplicate person ${item.person.id}`
          );
          seenIds.add(item.person.id);
        }
        cursor = (res.data.nextCursor as string | null) ?? undefined;
        pages += 1;
      } while (cursor && pages < 50);

      assert.equal(cursor, undefined, "Should reach final page");
      assert.equal(seenIds.size, reportedTotal);

      const overLimit = await mcpCallToolHttp(tokAFull.rawToken, "list_matches", {
        limit: 51,
      });
      assert.equal(overLimit.isError, true);
      assert.equal(overLimit.data.code, "VALIDATION_ERROR");

      return `${seenIds.size}/${reportedTotal} unique across ${pages} pages, limit 51 rejected`;
    }
  );

  // 19. CORS allowed origin headers, disallowed origin 403, preflight 204, no-Origin ok
  await runCase(
    rows,
    "19. CORS & Origin protection",
    "allowed=headers, evil=403, preflight=204, no-Origin=200",
    async () => {
      const preflight = await fetch(`${BASE_URL}/api/mcp`, {
        method: "OPTIONS",
        headers: { Origin: baseOrigin },
      });
      assert.equal(preflight.status, 204);
      assert.equal(
        preflight.headers.get("access-control-allow-origin"),
        baseOrigin
      );

      const allowedPost = await mcpJsonRpc(
        tokAFull.rawToken,
        { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
        { Origin: baseOrigin }
      );
      assert.equal(allowedPost.status, 200);
      assert.equal(
        allowedPost.headers.get("access-control-allow-origin"),
        baseOrigin
      );

      const evilPost = await mcpJsonRpc(
        tokAFull.rawToken,
        { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
        { Origin: "https://evil.example" }
      );
      assert.equal(evilPost.status, 403);

      const noOrigin = await mcpJsonRpc(tokAFull.rawToken, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      assert.equal(noOrigin.status, 200);

      return `preflight=${preflight.status}, allowed=${allowedPost.status}, evil=${evilPost.status}, noOrigin=${noOrigin.status}`;
    }
  );

  // 20. transport: Accept json-only -> application/json, Accept both -> SSE, GET -> 405, DELETE -> 405, bad JSON -> -32700, body > 1MB -> 413, protocol versions
  await runCase(
    rows,
    "20. Transport & protocol negotiation",
    "json/SSE/missing Accept, 2025-03-26..11-25, GET/DELETE 405, -32700, 413",
    async () => {
      // Protocol versions
      for (const [reqVer, expVer] of [
        ["2025-03-26", "2025-03-26"],
        ["2025-06-18", "2025-06-18"],
        ["2025-11-25", "2025-11-25"],
        ["2099-01-01", "2025-11-25"],
      ] as const) {
        const initRes = await mcpJsonRpc(tokAFull.rawToken, {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: reqVer,
            capabilities: {},
            clientInfo: { name: "matrix", version: "1.0" },
          },
        });
        assert.equal(initRes.status, 200);
        assert.ok(initRes.headers.get("content-type")?.includes("application/json"));
        const initJson = (await initRes.json()) as {
          result?: { protocolVersion?: string };
        };
        assert.equal(initJson.result?.protocolVersion, expVer);
      }

      // Missing Accept header
      const noAccept = await fetch(`${BASE_URL}/api/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokAFull.rawToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "matrix", version: "1.0" },
          },
        }),
      });
      assert.equal(noAccept.status, 200);
      assert.ok(noAccept.headers.get("content-type")?.includes("application/json"));

      // Accept both -> SSE + official SDK client connect
      const sseRes = await mcpJsonRpc(
        tokAFull.rawToken,
        {
          jsonrpc: "2.0",
          id: 3,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "matrix", version: "1.0" },
          },
        },
        { accept: "application/json, text/event-stream" }
      );
      assert.equal(sseRes.status, 200);
      assert.ok(sseRes.headers.get("content-type")?.includes("text/event-stream"));
      const sseText = await sseRes.text();
      assert.ok(sseText.includes("protocolVersion"));

      // Official SDK client connect (verifies GET 405 doesn't break or hang Client)
      const transport = new StreamableHTTPClientTransport(
        new URL(`${BASE_URL}/api/mcp`),
        {
          requestInit: {
            headers: { Authorization: `Bearer ${tokAFull.rawToken}` },
          },
        }
      );
      const client = new Client({ name: "matrix-sdk", version: "1.0.0" });
      await client.connect(transport);
      await client.close();

      // GET -> 405 Allow: POST, OPTIONS
      const getRes = await fetch(`${BASE_URL}/api/mcp`, {
        method: "GET",
        headers: {
          authorization: `Bearer ${tokAFull.rawToken}`,
          accept: "text/event-stream",
        },
      });
      assert.equal(getRes.status, 405);
      assert.equal(getRes.headers.get("allow"), "POST, OPTIONS");

      // DELETE -> 405 Allow: POST, OPTIONS
      const delRes = await fetch(`${BASE_URL}/api/mcp`, {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${tokAFull.rawToken}`,
        },
      });
      assert.equal(delRes.status, 405);
      assert.equal(delRes.headers.get("allow"), "POST, OPTIONS");

      // Bad JSON -> -32700
      const badJsonRes = await mcpJsonRpc(tokAFull.rawToken, "{not-valid-json");
      assert.equal(badJsonRes.status, 400);
      const badJsonBody = (await badJsonRes.json()) as {
        error?: { code?: number };
      };
      assert.equal(badJsonBody.error?.code, -32700);

      // Body > 1MB -> 413
      const bigBody = JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "get_profile",
          arguments: { pad: "x".repeat(1_100_000) },
        },
      });
      const tooLarge = await mcpJsonRpc(tokAFull.rawToken, bigBody);
      assert.equal(tooLarge.status, 413);
      const tlJson = (await tooLarge.json()) as { error?: { code?: number } };
      assert.equal(tlJson.error?.code, -32000);

      return "json/SSE/noAccept=200, GET/DELETE=405, badJSON=-32700, >1MB=413";
    }
  );

  // 21. auth boundary & excluded tools
  await runCase(
    rows,
    "21. Auth boundary & excluded tools",
    "no approve/agentMode tools; cookie-only /api/mcp=401; bearer-only /api/tokens=401",
    async () => {
      const listRes = await mcpJsonRpc(tokAFull.rawToken, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      const listJson = (await listRes.json()) as {
        result: { tools: Array<{ name: string }> };
      };
      const names = new Set(listJson.result.tools.map((t) => t.name));
      assert.equal(names.has("approve_send"), false);
      assert.equal(names.has("reject_send"), false);
      assert.equal(names.has("set_agent_mode"), false);
      for (const n of names) {
        assert.ok(!n.includes("approve"), `Unexpected approve tool: ${n}`);
        assert.ok(!n.includes("agent_mode"), `Unexpected mode tool: ${n}`);
      }

      // Session cookie alone on /api/mcp (no Bearer) -> 401
      const cookieOnlyMcp = await fetchWithJar(jarA, "/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {},
        }),
      });
      assert.equal(cookieOnlyMcp.status, 401);

      // Bearer token alone (no cookie) on /api/tokens -> 401
      const bearerGetTokens = await fetch(`${BASE_URL}/api/tokens`, {
        method: "GET",
        headers: { authorization: `Bearer ${tokAFull.rawToken}` },
      });
      assert.equal(bearerGetTokens.status, 401);

      const bearerPostTokens = await fetch(`${BASE_URL}/api/tokens`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokAFull.rawToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "ShouldFail",
          scopes: ["read"],
          expiresInDays: 30,
        }),
      });
      assert.equal(bearerPostTokens.status, 401);

      return `tools=${names.size}, cookie->mcp=${cookieOnlyMcp.status}, bearer->tokens=${bearerPostTokens.status}`;
    }
  );

  const markdown = formatMatrixMarkdown(rows);
  console.log(markdown);

  if (MATRIX_OUT) {
    await mkdir(path.dirname(path.resolve(MATRIX_OUT)), { recursive: true });
    await writeFile(MATRIX_OUT, markdown, "utf8");
  }

  const failed = rows.filter((r) => !r.pass);
  if (failed.length > 0) {
    console.error(`${failed.length} matrix case(s) failed.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
