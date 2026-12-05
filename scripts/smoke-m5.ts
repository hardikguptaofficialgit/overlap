import assert from "node:assert/strict";
import { extractFromAnswers, extractFromText } from "../lib/extract";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "../lib/sample-cv";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3099";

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
    callbackUrl: "/start",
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
  const session = (await sessionRes.json()) as { user?: { email?: string } };
  assert.equal(session.user?.email, email.toLowerCase());
  return jar;
}

async function main() {
  const suffix = Date.now();
  const user1Email = `smoke-m5-u1-${suffix}@overlap.local`;
  const user2Email = `smoke-m5-u2-${suffix}@overlap.local`;

  const jar1 = await signInDevUser(user1Email);

  // 1. Save sample profile & refresh matches
  const facts = [
    ...extractFromText(SAMPLE_CV_TEXT),
    ...extractFromAnswers(SAMPLE_ANSWERS),
  ];
  const putProfileRes = await fetchWithJar(jar1, "/api/profile", {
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
  assert.equal(putProfileRes.status, 200);

  const matchesRes = await fetchWithJar(jar1, "/api/matches");
  assert.equal(matchesRes.status, 200);
  const matchesData = (await matchesRes.json()) as {
    matches: Array<{ personId: string }>;
  };
  assert.ok(matchesData.matches.length > 0, "Expected >0 matches");
  const topPersonId = matchesData.matches[0]!.personId;

  // 2. Create draft for top match
  const createRes = await fetchWithJar(jar1, "/api/drafts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ personId: topPersonId }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { draft: { id: string } };
  const draftId = created.draft.id;

  // 3. Generate all 3 tones via API and verify sentences, factIds, and engine === "template"
  let lastBody = "";
  for (const tone of ["short", "warm", "bold"] as const) {
    const genRes = await fetchWithJar(jar1, `/api/drafts/${draftId}/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tone }),
    });
    assert.equal(genRes.status, 200, `Generate failed for tone ${tone}`);

    const gen = (await genRes.json()) as {
      engine: string;
      subject: string;
      body: string;
      sentences: Array<{ text: string; factIds: string[]; neutral: boolean }>;
      allowedFacts: Array<{ id: string }>;
      factCheck: { allBacked: boolean; unsupportedCount: number };
    };

    assert.equal(gen.engine, "template", "Expected engine 'template' without GEMINI_API_KEY");
    assert.ok(gen.sentences.length >= 3, `${tone} must have >=3 sentences`);
    assert.equal(gen.factCheck.allBacked, true);
    assert.equal(gen.factCheck.unsupportedCount, 0);

    const allowedIds = new Set(gen.allowedFacts.map((f) => f.id));
    for (const sentence of gen.sentences) {
      if (!sentence.neutral) {
        assert.ok(
          sentence.factIds.length > 0,
          `Non-neutral sentence must carry factIds (${tone}): ${sentence.text}`
        );
        for (const fid of sentence.factIds) {
          assert.ok(allowedIds.has(fid), `factId ${fid} must exist in allowedFacts`);
        }
      }
    }

    lastBody = gen.body;
  }

  // 4. Regenerate same tone ("bold") with incremented seed -> phrasing varies deterministically
  const regenRes = await fetchWithJar(jar1, `/api/drafts/${draftId}/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tone: "bold" }),
  });
  assert.equal(regenRes.status, 200);
  const regen = (await regenRes.json()) as { body: string; seed: number; engine: string };
  assert.equal(regen.engine, "template");
  assert.equal(regen.seed, 1);
  assert.notEqual(regen.body, lastBody, "Regenerate should vary phrasing");

  // 5. Edit body to add "I worked at Google." -> assert fact-check flags it & diff marks insertion
  const editedBody = `${regen.body}\n\nI worked at Google.`;
  const patchRes = await fetchWithJar(jar1, `/api/drafts/${draftId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body: editedBody }),
  });
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()) as {
    factCheck: {
      allBacked: boolean;
      unsupportedCount: number;
      sentences: Array<{ status: string; offendingPhrases: string[] }>;
    };
    diff: {
      hasChanges: boolean;
      addedWords: number;
      segments: Array<{ type: string; text: string }>;
    };
  };

  assert.equal(patched.factCheck.allBacked, false);
  assert.ok(patched.factCheck.unsupportedCount >= 1);
  const flagged = patched.factCheck.sentences.find((s) => s.status === "unsupported");
  assert.ok(flagged && flagged.offendingPhrases.includes("Google"), "Expected Google to be flagged");

  assert.equal(patched.diff.hasChanges, true);
  assert.ok(patched.diff.addedWords > 0);
  const insertedText = patched.diff.segments
    .filter((seg) => seg.type === "added")
    .map((seg) => seg.text)
    .join("");
  assert.ok(insertedText.includes("Google"), "Diff must mark the Google insertion");

  // 6. Verify /emails and /emails/[draftId] render 200
  const listPageRes = await fetchWithJar(jar1, "/emails");
  assert.equal(listPageRes.status, 200);
  const detailPageRes = await fetchWithJar(jar1, `/emails/${draftId}`);
  assert.equal(detailPageRes.status, 200);

  // 7. User isolation check
  const jar2 = await signInDevUser(user2Email);
  const u2GenRes = await fetchWithJar(jar2, `/api/drafts/${draftId}/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tone: "short" }),
  });
  assert.equal(u2GenRes.status, 404);

  console.log(
    `M5 smoke check passed: 3 tones generated via template, regenerate seed varied phrasing, Google flagged in fact-check, diff marked insertion, user isolation verified.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
