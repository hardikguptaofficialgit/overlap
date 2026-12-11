import assert from "node:assert/strict";
import { extractFromAnswers, extractFromText } from "../lib/extract";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "../lib/sample-cv";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3000";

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
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) {
    headers.set("cookie", cookieHeader);
  }
  const res = await fetch(`${BASE_URL}${path}`, {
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

  const loginRes = await fetchWithJar(jar, "/api/auth/callback/dev-credentials", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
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

async function main() {
  const suffix = Date.now();
  const jarA = await signInDevUser(`smoke-m16-a-${suffix}@overlap.local`);
  const jarB = await signInDevUser(`smoke-m16-b-${suffix}@overlap.local`);

  // Save sample profile for User A
  const facts = [
    ...extractFromText(SAMPLE_CV_TEXT),
    ...extractFromAnswers(SAMPLE_ANSWERS),
  ];
  const profileRes = await fetchWithJar(jarA, "/api/profile", {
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
  assert.equal(profileRes.status, 200, "PUT /api/profile must return 200");

  // Create draft for Harshil Mathur
  const createDraftRes = await fetchWithJar(jarA, "/api/drafts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      personId: "harshil-mathur",
      tone: "short",
      generate: true,
    }),
  });
  assert.equal(createDraftRes.status, 201, "POST /api/drafts must return 201");
  const { draft } = (await createDraftRes.json()) as {
    draft: { id: string; subject: string; body: string };
  };
  assert.ok(draft?.id, "Created draft must have an id");

  // --- M16b endpoints ---
  const summaryRes = await fetchWithJar(
    jarA,
    "/api/matches/harshil-mathur/summary"
  );
  assert.equal(summaryRes.status, 200, "GET summary must return 200");
  const summaryJson = (await summaryRes.json()) as {
    summary?: string;
    engine?: string;
  };
  assert.ok(summaryJson.summary && summaryJson.summary.length > 5);

  const subjectsRes = await fetchWithJar(
    jarA,
    `/api/drafts/${draft.id}/subjects`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject: draft.subject, body: draft.body }),
    }
  );
  assert.equal(subjectsRes.status, 200, "POST subjects must return 200");
  const subjectsJson = (await subjectsRes.json()) as { subjects?: string[] };
  assert.ok(
    Array.isArray(subjectsJson.subjects) && subjectsJson.subjects.length === 3
  );

  const firstSentence =
    draft.body
      .split(/\r?\n+/)
      .map((s) => s.trim())
      .find((s) => s.length > 10) ?? "Thanks for reading.";
  const rewriteRes = await fetchWithJar(
    jarA,
    `/api/drafts/${draft.id}/rewrite`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sentence: firstSentence, mode: "shorter" }),
    }
  );
  assert.equal(rewriteRes.status, 200, "POST rewrite must return 200");
  const rewriteJson = (await rewriteRes.json()) as {
    rewritten?: string;
    factCheck?: { allBacked: boolean };
  };
  assert.ok(rewriteJson.rewritten);
  assert.ok(rewriteJson.factCheck);

  const replySuggestRes = await fetchWithJar(
    jarA,
    `/api/track/${draft.id}/reply-suggest`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        replyText: "Interesting, what stack did you use for that?",
      }),
    }
  );
  assert.equal(replySuggestRes.status, 200, "POST reply-suggest must return 200");
  const replyJson = (await replySuggestRes.json()) as {
    subject?: string;
    body?: string;
  };
  assert.ok(replyJson.subject && replyJson.body);

  // Foreign 404 checks (User B cannot access User A's draft)
  for (const [method, url, payload] of [
    ["GET", `/api/drafts/${draft.id}`, undefined],
    ["POST", `/api/drafts/${draft.id}/subjects`, {}],
    [
      "POST",
      `/api/drafts/${draft.id}/rewrite`,
      { sentence: "Hello there", mode: "shorter" },
    ],
    [
      "POST",
      `/api/track/${draft.id}/reply-suggest`,
      { replyText: "Sounds good" },
    ],
    [
      "POST",
      `/api/drafts/${draft.id}/gmail-send`,
      { to: "founder@razorpay.com", confirm: true, idempotencyKey: "k-foreign" },
    ],
  ] as const) {
    const res = await fetchWithJar(jarB, url, {
      method,
      headers: payload ? { "content-type": "application/json" } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
    });
    assert.equal(res.status, 404, `Foreign ${method} ${url} must return 404`);
  }

  // 400 bad input checks
  const badSummary = await fetchWithJar(jarA, "/api/matches/bad_id!/summary");
  assert.equal(badSummary.status, 400, "Invalid personId summary must return 400");

  const badRewrite = await fetchWithJar(
    jarA,
    `/api/drafts/${draft.id}/rewrite`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sentence: "", mode: "shorter" }),
    }
  );
  assert.equal(badRewrite.status, 400, "Empty rewrite sentence must return 400");

  const badReply = await fetchWithJar(
    jarA,
    `/api/track/${draft.id}/reply-suggest`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ replyText: "" }),
    }
  );
  assert.equal(badReply.status, 400, "Empty replyText must return 400");

  // --- M16c endpoints (without Google) ---
  const settingsGet = await fetchWithJar(jarA, "/api/settings");
  assert.equal(settingsGet.status, 200, "GET /api/settings must return 200");
  const settingsJson = (await settingsGet.json()) as {
    settings?: { openTracking: boolean };
    gmailDailyCap?: number;
  };
  assert.equal(settingsJson.settings?.openTracking, false);
  assert.ok((settingsJson.gmailDailyCap ?? 0) > 0);

  const settingsOn = await fetchWithJar(jarA, "/api/settings", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ openTracking: true }),
  });
  assert.equal(settingsOn.status, 200);
  const settingsOnJson = (await settingsOn.json()) as {
    settings?: { openTracking: boolean };
  };
  assert.equal(settingsOnJson.settings?.openTracking, true);

  const settingsOff = await fetchWithJar(jarA, "/api/settings", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ openTracking: false }),
  });
  assert.equal(settingsOff.status, 200);

  // DNC CRUD
  const dncAddEmail = await fetchWithJar(jarA, "/api/dnc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entry: "blocked@razorpay.com", reason: "Smoke test" }),
  });
  assert.equal(dncAddEmail.status, 201, "POST /api/dnc email must return 201");
  const { entry: dncEmailEntry } = (await dncAddEmail.json()) as {
    entry: { id: string; entry: string };
  };

  const dncAddDomain = await fetchWithJar(jarA, "/api/dnc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entry: "@blocked-smoke.in" }),
  });
  assert.equal(dncAddDomain.status, 201, "POST /api/dnc domain must return 201");
  const { entry: dncDomainEntry } = (await dncAddDomain.json()) as {
    entry: { id: string; entry: string };
  };

  const dncList = await fetchWithJar(jarA, "/api/dnc");
  assert.equal(dncList.status, 200);
  const dncListJson = (await dncList.json()) as {
    entries: Array<{ id: string; entry: string }>;
  };
  assert.ok(dncListJson.entries.some((e) => e.id === dncEmailEntry.id));
  assert.ok(dncListJson.entries.some((e) => e.id === dncDomainEntry.id));

  // gmail-send without confirm -> 400 CONFIRM_REQUIRED
  const sendNoConfirm = await fetchWithJar(
    jarA,
    `/api/drafts/${draft.id}/gmail-send`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        to: "ok@example.com",
        confirm: false,
        idempotencyKey: `smoke-nc-${suffix}`,
      }),
    }
  );
  assert.equal(sendNoConfirm.status, 400, "gmail-send without confirm must return 400");

  // gmail-send to DNC email -> 409 DO_NOT_CONTACT
  const sendDncEmail = await fetchWithJar(
    jarA,
    `/api/drafts/${draft.id}/gmail-send`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        to: "blocked@razorpay.com",
        confirm: true,
        idempotencyKey: `smoke-dnc-e-${suffix}`,
      }),
    }
  );
  assert.equal(sendDncEmail.status, 409, "gmail-send to DNC email must return 409");

  // gmail-send to DNC domain -> 409 DO_NOT_CONTACT
  const sendDncDomain = await fetchWithJar(
    jarA,
    `/api/drafts/${draft.id}/gmail-send`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        to: "anyone@blocked-smoke.in",
        confirm: true,
        idempotencyKey: `smoke-dnc-d-${suffix}`,
      }),
    }
  );
  assert.equal(sendDncDomain.status, 409, "gmail-send to DNC domain must return 409");

  // Delete DNC entries
  const delEmail = await fetchWithJar(jarA, `/api/dnc/${dncEmailEntry.id}`, {
    method: "DELETE",
  });
  assert.equal(delEmail.status, 200);
  const delDomain = await fetchWithJar(
    jarA,
    `/api/dnc?id=${encodeURIComponent(dncDomainEntry.id)}`,
    { method: "DELETE" }
  );
  assert.equal(delDomain.status, 200);

  // gmail-send without Google connected -> 412 GMAIL_NOT_CONNECTED
  const sendNotConnected = await fetchWithJar(
    jarA,
    `/api/drafts/${draft.id}/gmail-send`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        to: "founder@example.com",
        confirm: true,
        idempotencyKey: `smoke-412-${suffix}`,
      }),
    }
  );
  assert.equal(
    sendNotConnected.status,
    412,
    "gmail-send without Gmail connected must return 412"
  );

  // Public open tracking pixel returns 200 43-byte GIF without auth
  const anonJar = new CookieJar();
  const pixelRes = await fetchWithJar(
    anonJar,
    `/api/t/o/nonexistent-smoke-${suffix}`
  );
  assert.equal(pixelRes.status, 200, "GET /api/t/o/[token] must return 200");
  assert.equal(pixelRes.headers.get("content-type"), "image/gif");
  const pixelBytes = await pixelRes.arrayBuffer();
  assert.equal(pixelBytes.byteLength, 43, "Pixel GIF must be 43 bytes");

  console.log(
    "M16 smoke check passed: M16b AI endpoints, foreign 404, 400 validation, settings, DNC CRUD, gmail-send guards (400/409/412), and open tracking pixel verified."
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
