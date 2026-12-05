import assert from "node:assert/strict";
import { extractFromAnswers, extractFromText } from "../lib/extract";
import { DAY_MS, type BoardState, markDraftSent } from "../lib/outreach/board";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "../lib/sample-cv";
import { getStore } from "../lib/store";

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
    callbackUrl: "/track",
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

async function getBoard(jar: CookieJar): Promise<BoardState> {
  const res = await fetchWithJar(jar, "/api/track");
  assert.equal(res.status, 200, "GET /api/track must return 200");
  return (await res.json()) as BoardState;
}

async function main() {
  const suffix = Date.now();
  const user1Email = `smoke-m6-u1-${suffix}@overlap.local`;
  const user2Email = `smoke-m6-u2-${suffix}@overlap.local`;

  const { jar: jar1, userId: user1Id } = await signInDevUser(user1Email);

  // 1. Save sample profile & fetch matches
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

  // 2. Check email confidence endpoint (returns candidates, MX status, score, costPer1k)
  const confRes = await fetchWithJar(
    jar1,
    `/api/people/${topPersonId}/email-confidence`
  );
  assert.equal(confRes.status, 200);
  const conf = (await confRes.json()) as {
    domain: string | null;
    mxStatus: string;
    score: number;
    label: string;
    limits: string;
    candidates: Array<{ email: string; emailConfidence: string; score: number }>;
    costPer1k: { thisCheckLabel: string; methods: Array<{ id: string }> };
  };
  assert.ok(conf.domain, "Expected domain");
  assert.ok(conf.candidates.length >= 3, "Expected pattern candidates");
  assert.equal(conf.candidates[0]!.emailConfidence, "pattern");
  assert.equal(
    conf.costPer1k.thisCheckLabel,
    "this check: $0, scaled by method"
  );
  assert.ok(conf.limits.toLowerCase().includes("catch-all"));

  // 3. Create draft and select candidate email as draft's To address
  const createRes = await fetchWithJar(jar1, "/api/drafts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ personId: topPersonId, generate: true, tone: "short" }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { draft: { id: string } };
  const draftId = created.draft.id;

  const chosenEmail = conf.candidates[0]!.email;
  const patchToRes = await fetchWithJar(jar1, `/api/drafts/${draftId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ toEmail: chosenEmail }),
  });
  assert.equal(patchToRes.status, 200);
  const patchedDraft = (await patchToRes.json()) as {
    draft: { toEmail?: string | null };
  };
  assert.equal(patchedDraft.draft.toEmail, chosenEmail);

  // Verify person.email in global dataset was NOT mutated
  const personRecord = await getStore().getPerson(topPersonId);
  assert.equal(personRecord?.person.email, null);

  // 4. Assert initial board column via API: Drafted (1)
  let board = await getBoard(jar1);
  assert.equal(board.counts.drafted, 1);
  assert.equal(board.counts.sent, 0);
  assert.equal(board.counts.replied, 0);

  // 5. Mark sent via API, then backdate sentAt by 4 days using test-only clock helper to verify Day-3 due logic
  const sentApiRes = await fetchWithJar(jar1, `/api/track/${draftId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "mark_sent", note: "Sent from Gmail" }),
  });
  assert.equal(sentApiRes.status, 200);

  board = await getBoard(jar1);
  assert.equal(board.counts.sent, 1);
  assert.equal(board.columns.sent[0]?.followUp?.tag, "Due in 3 days");

  await markDraftSent({
    store: getStore(),
    userId: user1Id,
    draftId,
    note: "Clock injected 4 days ago",
    now: Date.now() - 4 * DAY_MS,
  });

  board = await getBoard(jar1);
  assert.equal(board.counts.sent, 1);
  assert.equal(board.columns.sent[0]?.followUp?.step, 3);
  assert.equal(board.columns.sent[0]?.followUp?.isDue, true);
  assert.equal(board.columns.sent[0]?.followUp?.tag, "Follow-up due");

  // 6. Draft follow-up via API -> creates linked follow-up draft in Drafted & moves milestone to Day-7
  const followUpRes = await fetchWithJar(
    jar1,
    `/api/track/${draftId}/follow-up`,
    { method: "POST" }
  );
  assert.equal(followUpRes.status, 201);
  const followUpJson = (await followUpRes.json()) as {
    followUpDraft: { id: string; followUpOfDraftId: string; body: string };
  };
  assert.equal(followUpJson.followUpDraft.followUpOfDraftId, draftId);
  assert.ok(
    followUpJson.followUpDraft.body.toLowerCase().includes("no pressure")
  );

  board = await getBoard(jar1);
  assert.equal(board.counts.drafted, 1);
  assert.equal(board.counts.sent, 1);
  assert.equal(board.columns.sent[0]?.followUp?.step, 7);
  assert.equal(board.columns.sent[0]?.followUp?.isDue, false);
  assert.equal(board.columns.sent[0]?.followUp?.tag, "Due in 3 days");

  // Backdate sentAt by 8 days with test-only clock helper to verify Day-7 due logic
  await markDraftSent({
    store: getStore(),
    userId: user1Id,
    draftId,
    note: "Clock injected 8 days ago",
    now: Date.now() - 8 * DAY_MS,
  });

  board = await getBoard(jar1);
  assert.equal(board.columns.sent[0]?.followUp?.step, 7);
  assert.equal(board.columns.sent[0]?.followUp?.isDue, true);
  assert.equal(board.columns.sent[0]?.followUp?.tag, "Follow-up due");

  // 7. Mark replied via API and assert columns
  const repliedRes = await fetchWithJar(jar1, `/api/track/${draftId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action: "mark_replied",
      note: "Founder replied asking for a Friday chat",
    }),
  });
  assert.equal(repliedRes.status, 200);

  board = await getBoard(jar1);
  assert.equal(board.counts.drafted, 1);
  assert.equal(board.counts.sent, 0);
  assert.equal(board.counts.replied, 1);
  assert.equal(board.columns.replied[0]?.draftId, draftId);
  assert.equal(
    board.columns.replied[0]?.latestNote,
    "Founder replied asking for a Friday chat"
  );

  // 8. Verify /track page renders 200 and user isolation holds
  const trackPageRes = await fetchWithJar(jar1, "/track");
  assert.equal(trackPageRes.status, 200);

  const { jar: jar2 } = await signInDevUser(user2Email);
  const u2Board = await getBoard(jar2);
  assert.equal(u2Board.counts.total, 0);
  const u2Patch = await fetchWithJar(jar2, `/api/track/${draftId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "back_to_drafted" }),
  });
  assert.equal(u2Patch.status, 404);

  console.log(
    "M6 smoke check passed: email-confidence API, To selection, Day-3 & Day-7 follow-up due logic, follow-up draft, replied column, and user isolation verified."
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
