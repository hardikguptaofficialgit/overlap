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
  const user1Email = `smoke-u1-${suffix}@overlap.local`;
  const user2Email = `smoke-u2-${suffix}@overlap.local`;

  const jar1 = await signInDevUser(user1Email);

  // User 1 starts with no profile
  const initialMatchesRes = await fetchWithJar(jar1, "/api/matches");
  assert.equal(initialMatchesRes.status, 200);
  const initialMatches = (await initialMatchesRes.json()) as {
    hasProfile: boolean;
    matches: unknown[];
  };
  assert.equal(initialMatches.hasProfile, false);
  assert.equal(initialMatches.matches.length, 0);

  // PUT sample profile
  const facts = [
    ...extractFromText(SAMPLE_CV_TEXT),
    ...extractFromAnswers(SAMPLE_ANSWERS),
  ];
  const putRes = await fetchWithJar(jar1, "/api/profile", {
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
  assert.equal(putRes.status, 200, "PUT /api/profile must return 200");

  // Call refresh
  const refreshRes = await fetchWithJar(jar1, "/api/matches/refresh", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(refreshRes.status, 200, "POST /api/matches/refresh must return 200");

  // GET /api/matches returns >0 people with chips grounded in profile facts
  const matchesRes = await fetchWithJar(jar1, "/api/matches");
  assert.equal(matchesRes.status, 200);
  const matchesData = (await matchesRes.json()) as {
    hasProfile: boolean;
    matches: Array<{
      personId: string;
      score: number;
      chips: Array<{ kind: string; userFact: string; personFact: string }>;
    }>;
  };
  assert.equal(matchesData.hasProfile, true);
  assert.ok(matchesData.matches.length > 0, "Expected >0 matched founders");

  const allowedUserFacts = new Set([
    ...facts.map((f) => f.value.toLowerCase()),
    ...SAMPLE_ANSWERS.targetSectors.map((s) => s.toLowerCase()),
  ]);

  for (const match of matchesData.matches) {
    assert.ok(match.score > 0);
    assert.ok(match.chips.length > 0 && match.chips.length <= 3);
    for (const chip of match.chips) {
      assert.ok(
        allowedUserFacts.has(chip.userFact.toLowerCase()),
        `Chip userFact "${chip.userFact}" did not come from saved profile`
      );
    }
  }

  // Create draft stub, edit it, read it back
  const topPersonId = matchesData.matches[0]!.personId;
  const createDraftRes = await fetchWithJar(jar1, "/api/drafts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ personId: topPersonId }),
  });
  assert.equal(createDraftRes.status, 201);
  const created = (await createDraftRes.json()) as {
    draft: { id: string; status: string; body: string };
  };
  assert.equal(created.draft.status, "draft");
  assert.equal(created.draft.body, "");

  const patchRes = await fetchWithJar(jar1, `/api/drafts/${created.draft.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      subject: "Quick note on shared overlap",
      body: "Hi, noticed we both worked on fintech rails.",
    }),
  });
  assert.equal(patchRes.status, 200);

  const getDraftRes = await fetchWithJar(jar1, `/api/drafts/${created.draft.id}`);
  assert.equal(getDraftRes.status, 200);
  const readBack = (await getDraftRes.json()) as {
    draft: { subject: string; body: string; status: string };
  };
  assert.equal(readBack.draft.subject, "Quick note on shared overlap");
  assert.equal(readBack.draft.body, "Hi, noticed we both worked on fintech rails.");

  const draftPageRes = await fetchWithJar(jar1, `/emails/${created.draft.id}`);
  assert.equal(draftPageRes.status, 200);
  const draftHtml = await draftPageRes.text();
  assert.ok(draftHtml.includes("Quick note on shared overlap"));

  // Second user sees none of User 1's matches or drafts
  const jar2 = await signInDevUser(user2Email);
  const u2MatchesRes = await fetchWithJar(jar2, "/api/matches");
  assert.equal(u2MatchesRes.status, 200);
  const u2Matches = (await u2MatchesRes.json()) as {
    hasProfile: boolean;
    matches: unknown[];
  };
  assert.equal(u2Matches.hasProfile, false);
  assert.equal(u2Matches.matches.length, 0);

  const u2DraftsRes = await fetchWithJar(jar2, "/api/drafts");
  assert.equal(u2DraftsRes.status, 200);
  const u2Drafts = (await u2DraftsRes.json()) as { drafts: unknown[] };
  assert.equal(u2Drafts.drafts.length, 0);

  const u2ForbiddenDraft = await fetchWithJar(
    jar2,
    `/api/drafts/${created.draft.id}`
  );
  assert.equal(u2ForbiddenDraft.status, 404);

  console.log(
    `M4 smoke check passed: ${matchesData.matches.length} matches, draft ${created.draft.id} created/edited/verified, user isolation confirmed.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
