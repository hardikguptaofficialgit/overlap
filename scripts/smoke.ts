import assert from "node:assert/strict";
import startupsDataset from "../data/startups.json";
import { extractFromAnswers, extractFromText } from "../lib/extract";
import type { BoardState } from "../lib/outreach/board";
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

async function signInDevUser(
  email: string
): Promise<{ jar: CookieJar; userId: string }> {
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
  assert.equal(sessionRes.status, 200);
  const session = (await sessionRes.json()) as {
    user?: { id?: string; email?: string };
  };
  assert.equal(session.user?.email, email.toLowerCase());
  assert.ok(session.user?.id, "Session user id must be present");
  return { jar, userId: session.user.id };
}

async function main() {
  let failures = 0;

  async function runStep(name: string, fn: () => Promise<string | void>) {
    try {
      const detail = await fn();
      console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
    } catch (error) {
      failures += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`FAIL  ${name} — ${message}`);
    }
  }

  const suffix = Date.now();
  const user1Email = `smoke-u1-${suffix}@overlap.local`;
  const user2Email = `smoke-u2-${suffix}@overlap.local`;

  let jar1 = new CookieJar();
  let topPersonId = "";
  let draftId = "";
  let generatedBody = "";

  await runStep("1. Dev sign-in", async () => {
    const res = await signInDevUser(user1Email);
    jar1 = res.jar;
    return `signed in ${user1Email}`;
  });

  await runStep("2. Create profile & facts", async () => {
    const facts = [
      ...extractFromText(SAMPLE_CV_TEXT),
      ...extractFromAnswers(SAMPLE_ANSWERS),
    ];
    const res = await fetchWithJar(jar1, "/api/profile", {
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
    assert.equal(res.status, 200, `Expected 200, got ${res.status}`);
    return `${facts.length} facts persisted`;
  });

  await runStep("3. Refresh & list matches", async () => {
    const refreshRes = await fetchWithJar(jar1, "/api/matches/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ force: true }),
    });
    assert.equal(refreshRes.status, 200);

    const matchesRes = await fetchWithJar(jar1, "/api/matches");
    assert.equal(matchesRes.status, 200);
    const data = (await matchesRes.json()) as {
      matches: Array<{ personId: string; score: number }>;
    };
    assert.ok(data.matches.length > 0, "Expected >0 matches");
    topPersonId = data.matches[0]!.personId;
    return `${data.matches.length} matches (top=${topPersonId})`;
  });

  await runStep("4. Search index & filters", async () => {
    const indexRes = await fetchWithJar(jar1, "/api/search-index");
    assert.equal(indexRes.status, 200);
    const index = (await indexRes.json()) as {
      companies: Array<{ id: string }>;
      people: Array<{ id: string }>;
    };
    const expectedCompanies = startupsDataset.startups.length;
    const expectedPeople = startupsDataset.startups.reduce(
      (sum, startup) => sum + startup.founders.length,
      0
    );
    assert.equal(
      index.companies.length,
      expectedCompanies,
      `Expected ${expectedCompanies} companies in index`
    );
    assert.equal(
      index.people.length,
      expectedPeople,
      `Expected ${expectedPeople} people in index`
    );

    const companiesPageRes = await fetchWithJar(
      jar1,
      "/companies?stage=Series+B&hiring=1"
    );
    assert.equal(companiesPageRes.status, 200);
    const matchesPageRes = await fetchWithJar(jar1, "/matches?hiring=1");
    assert.equal(matchesPageRes.status, 200);
    return `${index.companies.length} companies, ${index.people.length} founders indexed`;
  });

  await runStep("5. Create & regenerate draft", async () => {
    assert.ok(topPersonId, "Missing topPersonId from step 3");
    const createRes = await fetchWithJar(jar1, "/api/drafts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        personId: topPersonId,
        generate: true,
        tone: "short",
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { draft: { id: string } };
    draftId = created.draft.id;

    const regenRes = await fetchWithJar(jar1, `/api/drafts/${draftId}/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tone: "warm", seed: 1, save: true }),
    });
    assert.equal(regenRes.status, 200);
    const regen = (await regenRes.json()) as {
      draft: { body: string };
      engine: string;
    };
    generatedBody = regen.draft.body;
    assert.ok(generatedBody.length > 20, "Generated draft body is empty");
    return `draft ${draftId} (${regen.engine})`;
  });

  await runStep("6. Fact-check edited & backed draft", async () => {
    assert.ok(draftId, "Missing draftId from step 5");
    const badPatch = await fetchWithJar(jar1, `/api/drafts/${draftId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        body: `${generatedBody}\n\nI previously shipped payments at AcmeFakeCorp in 2029.`,
      }),
    });
    assert.equal(badPatch.status, 200);
    const badData = (await badPatch.json()) as {
      factCheck: { allBacked: boolean; unsupportedCount: number };
    };
    assert.equal(badData.factCheck.allBacked, false);
    assert.ok(badData.factCheck.unsupportedCount >= 1);

    const restorePatch = await fetchWithJar(jar1, `/api/drafts/${draftId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: generatedBody }),
    });
    assert.equal(restorePatch.status, 200);
    const cleanData = (await restorePatch.json()) as {
      factCheck: { allBacked: boolean; unsupportedCount: number };
    };
    assert.equal(cleanData.factCheck.allBacked, true);
    assert.equal(cleanData.factCheck.unsupportedCount, 0);
    return "flagged unbacked edit, verified clean restore";
  });

  await runStep("7. Email confidence (mock-free)", async () => {
    assert.ok(topPersonId, "Missing topPersonId");
    const res = await fetchWithJar(
      jar1,
      `/api/people/${topPersonId}/email-confidence`
    );
    assert.equal(res.status, 200);
    const conf = (await res.json()) as {
      domain: string | null;
      mxStatus: string;
      timedOut: boolean;
      score: number;
      label: string;
      limits: string;
      candidates: Array<{ email: string }>;
      costPer1k: { thisCheckLabel: string };
    };
    assert.ok(conf.domain, "Expected domain");
    assert.ok(conf.candidates.length >= 3, "Expected pattern candidates");
    assert.ok(conf.limits.toLowerCase().includes("catch-all"));
    assert.equal(
      conf.costPer1k.thisCheckLabel,
      "this check: $0, scaled by method"
    );

    if (conf.mxStatus === "none" || conf.timedOut) {
      return `domain=${conf.domain}; MX network check unavailable/timed out — skipped gracefully`;
    }
    return `domain=${conf.domain}; mxStatus=${conf.mxStatus}; score=${conf.score} (${conf.label})`;
  });

  await runStep("8. Outreach board transitions & follow-up", async () => {
    assert.ok(draftId, "Missing draftId");
    const res0 = await fetchWithJar(jar1, "/api/track");
    assert.equal(res0.status, 200);
    const b0 = (await res0.json()) as BoardState;
    assert.equal(b0.counts.drafted, 1);

    const sentRes = await fetchWithJar(jar1, `/api/track/${draftId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "mark_sent", note: "Smoke sent" }),
    });
    assert.equal(sentRes.status, 200);

    const followUpRes = await fetchWithJar(
      jar1,
      `/api/track/${draftId}/follow-up`,
      { method: "POST" }
    );
    assert.equal(followUpRes.status, 201);

    const repliedRes = await fetchWithJar(jar1, `/api/track/${draftId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "mark_replied", note: "Smoke reply" }),
    });
    assert.equal(repliedRes.status, 200);

    const boardRes = await fetchWithJar(jar1, "/api/track");
    assert.equal(boardRes.status, 200);
    const finalBoard = (await boardRes.json()) as BoardState;
    assert.equal(finalBoard.counts.drafted, 1);
    assert.equal(finalBoard.counts.replied, 1);

    const trackHtml = await fetchWithJar(jar1, "/track");
    assert.equal(trackHtml.status, 200);
    return `drafted=${finalBoard.counts.drafted}, replied=${finalBoard.counts.replied}`;
  });

  await runStep("9. Per-user isolation", async () => {
    const { jar: jar2 } = await signInDevUser(user2Email);
    const boardRes = await fetchWithJar(jar2, "/api/track");
    assert.equal(boardRes.status, 200);
    const board = (await boardRes.json()) as BoardState;
    assert.equal(board.counts.total, 0);

    const patchRes = await fetchWithJar(jar2, `/api/track/${draftId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "back_to_drafted" }),
    });
    assert.equal(patchRes.status, 404);
    return "cross-user board isolated (404 on foreign draft)";
  });

  if (failures > 0) {
    console.error(`\nSmoke check finished with ${failures} failure(s).`);
    process.exit(1);
  }
  console.log("\nAll smoke steps passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
