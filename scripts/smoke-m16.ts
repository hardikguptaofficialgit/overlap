import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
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

  // Calendar events before connecting -> 412 CALENDAR_NOT_CONNECTED
  const calBeforeConnect = await fetchWithJar(jarA, "/api/calendar/events");
  assert.equal(
    calBeforeConnect.status,
    412,
    "GET /api/calendar/events without Calendar connected must return 412"
  );

  // --- M16d fake Google transport flow (runs when OVERLAP_FAKE_GOOGLE=true on dev server) ---
  const connectGmailRes = await fetchWithJar(
    jarA,
    "/api/integrations/google/connect?feature=gmail"
  );
  assert.equal(connectGmailRes.status, 307);
  const gmailLoc = connectGmailRes.headers.get("location") ?? "";
  if (gmailLoc.includes("connected=gmail")) {
    const connectCalRes = await fetchWithJar(
      jarA,
      "/api/integrations/google/connect?feature=calendar"
    );
    assert.equal(connectCalRes.status, 307);
    assert.ok(
      (connectCalRes.headers.get("location") ?? "").includes("connected=calendar"),
      "Calendar connect must redirect with connected=calendar"
    );

    // Toggle autoCalendar on & off
    const autoCalOn = await fetchWithJar(jarA, "/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autoCalendar: true }),
    });
    assert.equal(autoCalOn.status, 200);
    assert.equal(
      ((await autoCalOn.json()) as { settings: { autoCalendar: boolean } })
        .settings.autoCalendar,
      true
    );
    const autoCalOff = await fetchWithJar(jarA, "/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autoCalendar: false }),
    });
    assert.equal(autoCalOff.status, 200);

    // Send with confirm -> 200 & duplicate: false
    const sendIdemKey = `smoke-send-${suffix}`;
    const sendOkRes = await fetchWithJar(
      jarA,
      `/api/drafts/${draft.id}/gmail-send`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: "harshil@razorpay.com",
          confirm: true,
          idempotencyKey: sendIdemKey,
        }),
      }
    );
    assert.equal(sendOkRes.status, 200, "Fake gmail-send with confirm must succeed");
    const sendOkJson = (await sendOkRes.json()) as {
      duplicate: boolean;
      threadId: string;
    };
    assert.equal(sendOkJson.duplicate, false);
    assert.ok(sendOkJson.threadId);

    // Duplicate idempotency returns duplicate: true
    const dupRes = await fetchWithJar(
      jarA,
      `/api/drafts/${draft.id}/gmail-send`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: "harshil@razorpay.com",
          confirm: true,
          idempotencyKey: sendIdemKey,
        }),
      }
    );
    assert.equal(dupRes.status, 200);
    const dupJson = (await dupRes.json()) as { duplicate: boolean };
    assert.equal(dupJson.duplicate, true);

    // Follow-up tasks auto-created (Day 3 + Day 7)
    const tasksRes = await fetchWithJar(jarA, "/api/tasks");
    assert.equal(tasksRes.status, 200);
    const tasksJson = (await tasksRes.json()) as {
      tasks: Array<{
        id: string;
        draftId: string | null;
        kind: string;
        status: string;
        calendarEventId: string | null;
      }>;
    };
    const draftTasks = tasksJson.tasks.filter((t) => t.draftId === draft.id);
    assert.equal(draftTasks.length, 2, "Day 3 & Day 7 tasks must be auto-created");
    const day3Task = draftTasks.find((t) => t.kind === "followup_day3")!;
    assert.ok(day3Task);

    // Foreign 404 on tasks & calendar
    const foreignTaskPatch = await fetchWithJar(jarB, `/api/tasks/${day3Task.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "done" }),
    });
    assert.equal(foreignTaskPatch.status, 404);
    const foreignTaskCal = await fetchWithJar(
      jarB,
      `/api/tasks/${day3Task.id}/calendar`,
      { method: "POST" }
    );
    assert.equal(foreignTaskCal.status, 404);

    // Add Day-3 task to Calendar, then update idempotently
    const calAddRes = await fetchWithJar(
      jarA,
      `/api/tasks/${day3Task.id}/calendar`,
      { method: "POST" }
    );
    assert.equal(calAddRes.status, 200);
    const calAddJson = (await calAddRes.json()) as {
      action: string;
      task: { calendarEventId: string | null };
    };
    assert.equal(calAddJson.action, "created");
    assert.ok(calAddJson.task.calendarEventId);

    const calUpdateRes = await fetchWithJar(
      jarA,
      `/api/tasks/${day3Task.id}/calendar`,
      { method: "POST" }
    );
    assert.equal(calUpdateRes.status, 200);
    const calUpdateJson = (await calUpdateRes.json()) as { action: string };
    assert.equal(calUpdateJson.action, "updated");

    // List upcoming calendar events
    const eventsRes = await fetchWithJar(jarA, "/api/calendar/events");
    assert.equal(eventsRes.status, 200);
    const eventsJson = (await eventsRes.json()) as {
      events: Array<{ id: string; overlapTaskId: string | null }>;
    };
    assert.ok(
      eventsJson.events.some((e) => e.overlapTaskId === day3Task.id),
      "Upcoming calendar events must include added task"
    );

    // Simulate reply -> sync -> Replied -> follow-up tasks cancelled
    const simReplyRes = await fetchWithJar(jarA, "/api/dev/fake-google/reply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        threadId: sendOkJson.threadId,
        from: "harshil@razorpay.com",
      }),
    });
    assert.equal(simReplyRes.status, 200);

    const syncRes = await fetchWithJar(jarA, "/api/track/sync", {
      method: "POST",
    });
    assert.equal(syncRes.status, 200);
    const syncJson = (await syncRes.json()) as {
      repliesFound: number;
      board: { columns: { replied: Array<{ draftId: string }> } };
    };
    assert.ok(syncJson.repliesFound >= 1, "Reply sync must detect simulated reply");
    assert.ok(
      syncJson.board.columns.replied.some((c) => c.draftId === draft.id),
      "Draft must move to Replied column"
    );

    const tasksAfterReplyRes = await fetchWithJar(jarA, "/api/tasks");
    const tasksAfterReplyJson = (await tasksAfterReplyRes.json()) as {
      tasks: Array<{ id: string; draftId: string | null; status: string }>;
    };
    assert.equal(
      tasksAfterReplyJson.tasks.filter(
        (t) => t.draftId === draft.id && t.status === "open"
      ).length,
      0,
      "Open follow-up tasks must be cancelled after reply"
    );

    // Custom task CRUD + Calendar remove
    const customTaskRes = await fetchWithJar(jarA, "/api/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Smoke custom reminder",
        dueAt: "2026-12-20",
        notes: "Test note",
      }),
    });
    assert.equal(customTaskRes.status, 201);
    const { task: customTask } = (await customTaskRes.json()) as {
      task: { id: string };
    };
    const customCalAdd = await fetchWithJar(
      jarA,
      `/api/tasks/${customTask.id}/calendar`,
      { method: "POST" }
    );
    assert.equal(customCalAdd.status, 200);
    const customCalDel = await fetchWithJar(
      jarA,
      `/api/tasks/${customTask.id}/calendar`,
      { method: "DELETE" }
    );
    assert.equal(customCalDel.status, 200);
    const customTaskDel = await fetchWithJar(jarA, `/api/tasks/${customTask.id}`, {
      method: "DELETE",
    });
    assert.equal(customTaskDel.status, 200);

    // Daily cap check (set GMAIL_DAILY_CAP=3 for fast smoke)
    const cap = settingsJson.gmailDailyCap ?? 20;
    let remainingToCap = cap - 1; // 1 already sent above
    let capDraftIdx = 0;
    while (remainingToCap > 0 && capDraftIdx < 25) {
      capDraftIdx += 1;
      const dRes = await fetchWithJar(jarA, "/api/drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          personId: "shashank-kumar",
          tone: "short",
          generate: true,
        }),
      });
      assert.equal(dRes.status, 201);
      const { draft: capDraft } = (await dRes.json()) as {
        draft: { id: string };
      };
      const sRes = await fetchWithJar(
        jarA,
        `/api/drafts/${capDraft.id}/gmail-send`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            to: `cap-${capDraftIdx}@example.com`,
            confirm: true,
            idempotencyKey: `smoke-cap-${capDraftIdx}-${suffix}`,
          }),
        }
      );
      if (sRes.status === 429) {
        break;
      }
      assert.equal(sRes.status, 200);
      remainingToCap -= 1;
    }

    // Next send hits 429 DAILY_CAP
    const overCapDraftRes = await fetchWithJar(jarA, "/api/drafts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        personId: "shashank-kumar",
        tone: "short",
        generate: true,
      }),
    });
    assert.equal(overCapDraftRes.status, 201);
    const { draft: overCapDraft } = (await overCapDraftRes.json()) as {
      draft: { id: string };
    };
    const overCapSend = await fetchWithJar(
      jarA,
      `/api/drafts/${overCapDraft.id}/gmail-send`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: "overcap@example.com",
          confirm: true,
          idempotencyKey: `smoke-overcap-${suffix}`,
        }),
      }
    );
    assert.equal(overCapSend.status, 429, "Send over daily cap must return 429");
    const overCapJson = (await overCapSend.json()) as {
      error?: { code?: string };
    };
    assert.equal(overCapJson.error?.code, "DAILY_CAP");

    // Disconnect -> 412 on gmail-send and calendar/events
    const discRes = await fetchWithJar(
      jarA,
      "/api/integrations/google/disconnect",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ feature: "gmail" }),
      }
    );
    assert.equal(discRes.status, 200);

    const calAfterDisc = await fetchWithJar(jarA, "/api/calendar/events");
    assert.equal(calAfterDisc.status, 412);

    // Fresh user connects -> disconnects -> gmail-send and calendar/events both return 412
    const jarC = await signInDevUser(`smoke-m16-c-${suffix}@overlap.local`);
    await fetchWithJar(jarC, "/api/profile", {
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
    const draftCRes = await fetchWithJar(jarC, "/api/drafts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        personId: "harshil-mathur",
        tone: "short",
        generate: true,
      }),
    });
    assert.equal(draftCRes.status, 201);
    const { draft: draftC } = (await draftCRes.json()) as {
      draft: { id: string };
    };
    const connC = await fetchWithJar(
      jarC,
      "/api/integrations/google/connect?feature=gmail"
    );
    assert.equal(connC.status, 307);
    const discC = await fetchWithJar(
      jarC,
      "/api/integrations/google/disconnect",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ feature: "gmail" }),
      }
    );
    assert.equal(discC.status, 200);
    const sendAfterDisc = await fetchWithJar(
      jarC,
      `/api/drafts/${draftC.id}/gmail-send`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: "afterdisc@example.com",
          confirm: true,
          idempotencyKey: `smoke-afterdisc-${suffix}`,
        }),
      }
    );
    assert.equal(sendAfterDisc.status, 412);

    // /tasks SSR page loads 200 for authenticated user
    const tasksPageRes = await fetchWithJar(jarA, "/tasks");
    assert.equal(tasksPageRes.status, 200, "GET /tasks must return 200");
  }

  // --- M16e MCP HTTP smoke ---
  const docsRes = await fetch(`${BASE_URL}/docs/mcp`);
  assert.equal(docsRes.status, 200, "GET /docs/mcp must be public 200");

  const unauthMcpRes = await fetch(`${BASE_URL}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "smoke", version: "1.0" },
      },
    }),
  });
  assert.equal(unauthMcpRes.status, 401, "Unauthenticated /api/mcp must return 401");
  assert.equal(
    unauthMcpRes.headers.get("www-authenticate"),
    'Bearer realm="overlap"'
  );

  // Create API token via session API (jarA)
  const createTokenRes = await fetchWithJar(jarA, "/api/tokens", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: `Smoke MCP ${suffix}`,
      scopes: ["read", "draft", "send", "calendar"],
      expiresInDays: 30,
    }),
  });
  assert.equal(createTokenRes.status, 201, "POST /api/tokens must return 201");
  const { token: createdToken, rawToken } = (await createTokenRes.json()) as {
    token: { id: string; prefix: string };
    rawToken: string;
  };
  assert.ok(rawToken.startsWith("ovl_"), "rawToken must start with ovl_");

  // Connect official SDK Client over HTTP
  const mcpTransport = new StreamableHTTPClientTransport(
    new URL(`${BASE_URL}/api/mcp`),
    {
      requestInit: {
        headers: { Authorization: `Bearer ${rawToken}` },
      },
    }
  );
  const mcpClient = new Client({ name: "smoke-mcp", version: "1.0.0" });
  await mcpClient.connect(mcpTransport);

  const toolsResult = await mcpClient.listTools();
  assert.ok(
    toolsResult.tools.length >= 30,
    "tools/list must expose all Overlap MCP tools"
  );

  const mcpProfile = await mcpClient.callTool({
    name: "get_profile",
    arguments: {},
  });
  assert.equal(mcpProfile.isError, undefined);

  const mcpMatches = await mcpClient.callTool({
    name: "list_matches",
    arguments: { limit: 3 },
  });
  assert.equal(mcpMatches.isError, undefined);

  const mcpDraft = await mcpClient.callTool({
    name: "create_draft",
    arguments: { personId: "harshil-mathur", tone: "short" },
  });
  assert.equal(mcpDraft.isError, undefined);

  const mcpBoard = await mcpClient.callTool({
    name: "get_board",
    arguments: {},
  });
  assert.equal(mcpBoard.isError, undefined);

  await mcpClient.close();

  // Revoke token -> subsequent /api/mcp call returns 401
  const revokeRes = await fetchWithJar(
    jarA,
    `/api/tokens/${createdToken.id}`,
    { method: "DELETE" }
  );
  assert.equal(revokeRes.status, 200, "DELETE /api/tokens/[id] must return 200");

  const revokedMcpRes = await fetch(`${BASE_URL}/api/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${rawToken}`,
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
  assert.equal(revokedMcpRes.status, 401, "Revoked token must return 401");

  console.log(
    "M16 smoke check passed: M16b AI endpoints, foreign 404, 400 validation, settings, DNC CRUD, gmail-send guards (400/409/412), open tracking pixel, fake Google Gmail+Calendar+Tasks lifecycle, and MCP HTTP server verified."
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
