import assert from "node:assert/strict";
import type { BoardState } from "../lib/outreach/board";
import type { Draft } from "../lib/types";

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
    callbackUrl: "/emails",
    json: "true",
  });

  const loginRes = await fetchWithJar(jar, "/api/auth/callback/dev-credentials", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  assert.ok(
    loginRes.status === 200 || loginRes.status === 302,
    `Dev login failed with HTTP ${loginRes.status}`
  );

  const sessionRes = await fetchWithJar(jar, "/api/auth/session");
  assert.equal(sessionRes.status, 200);
  const session = (await sessionRes.json()) as {
    user?: { id?: string; email?: string };
  };
  assert.equal(session.user?.email?.toLowerCase(), email.toLowerCase());
  assert.ok(session.user?.id, "Session user id must be present");
  return jar;
}

async function findOrCreateDraft(jar: CookieJar): Promise<string> {
  const listRes = await fetchWithJar(jar, "/api/drafts");
  assert.equal(listRes.status, 200, `GET /api/drafts returned ${listRes.status}`);
  const listJson = (await listRes.json()) as { drafts?: Draft[] };
  const reusable = listJson.drafts?.find(
    (d) =>
      d.status !== "sent" &&
      d.status !== "replied" &&
      d.subject.trim().length > 0 &&
      d.body.trim().length > 0
  );
  if (reusable) {
    return reusable.id;
  }

  const indexRes = await fetchWithJar(jar, "/api/search-index");
  assert.equal(
    indexRes.status,
    200,
    `GET /api/search-index returned ${indexRes.status}`
  );
  const indexJson = (await indexRes.json()) as {
    people?: Array<{ id: string }>;
  };
  const personId = indexJson.people?.[0]?.id;
  assert.ok(personId, "Expected at least one founder in search index");

  const createRes = await fetchWithJar(jar, "/api/drafts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      personId,
      subject: "Overlap self-test draft",
      body: "Hi — this is a one-shot self-only test email from Overlap.",
    }),
  });
  assert.equal(
    createRes.status,
    201,
    `POST /api/drafts returned ${createRes.status}`
  );
  const created = (await createRes.json()) as { draft?: { id?: string } };
  assert.ok(created.draft?.id, "Created draft id missing");
  return created.draft.id;
}

function findDraftBoardColumn(board: BoardState, draftId: string): string {
  if (board.columns.drafted.some((c) => c.draftId === draftId)) {
    return "drafted";
  }
  if (board.columns.sent.some((c) => c.draftId === draftId)) {
    return "sent";
  }
  if (board.columns.replied.some((c) => c.draftId === draftId)) {
    return "replied";
  }
  return "unknown";
}

async function main() {
  const sendTestEmail = process.env.SEND_TEST_EMAIL?.trim();
  if (!sendTestEmail) {
    console.error("SEND_TEST_EMAIL is required.");
    process.exit(1);
  }

  const jar = await signInDevUser(sendTestEmail);
  const draftId = await findOrCreateDraft(jar);

  const sendRes = await fetchWithJar(jar, `/api/drafts/${draftId}/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });

  let resendId = "(none)";
  let sentAt = "(none)";
  try {
    const sendJson = (await sendRes.json()) as {
      id?: string;
      sentAt?: string | null;
    };
    if (sendJson.id) resendId = sendJson.id;
    if (sendJson.sentAt) sentAt = sendJson.sentAt;
  } catch {
    // Ignore JSON parse failures on non-JSON responses
  }

  let boardColumn = "unknown";
  const trackRes = await fetchWithJar(jar, "/api/track");
  if (trackRes.ok) {
    const board = (await trackRes.json()) as BoardState;
    boardColumn = findDraftBoardColumn(board, draftId);
  }

  console.log(`HTTP status: ${sendRes.status}`);
  console.log(`Resend id: ${resendId}`);
  console.log(`sentAt: ${sentAt}`);
  console.log(`Board column: ${boardColumn}`);

  if (!sendRes.ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : "Unexpected error";
  console.error(message);
  process.exit(1);
});
