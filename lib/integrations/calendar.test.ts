import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  CalendarError,
  createEvent,
  deleteEvent,
  GOOGLE_CALENDAR_EVENTS_URL,
  listUpcoming,
  updateEvent,
} from "./calendar";
import {
  CALENDAR_EVENTS_SCOPE,
  encryptToken,
  GOOGLE_TOKEN_URL,
} from "./google";
import { createFileStore } from "@/lib/store";
import { syncTaskToCalendar } from "@/lib/tasks/tasks";
import type { Task } from "@/lib/types";

const TEST_SECRET = "calendar-test-auth-secret-1234567890";

describe("lib/integrations/calendar", () => {
  let tmpDir: string;

  before(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-cal-test-"));
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  function makeTask(overrides: Partial<Task> = {}): Task {
    return {
      id: "task-cal-1",
      userId: "cal-user-1",
      draftId: "draft-1",
      personId: "harshil-mathur",
      title: "Day 3 follow-up: Harshil Mathur (Razorpay)",
      notes: "Draft: Quick note",
      dueAt: "2026-12-15",
      kind: "followup_day3",
      status: "open",
      calendarEventId: null,
      calendarSyncedAt: null,
      createdAt: "2026-12-11T10:00:00.000Z",
      ...overrides,
    };
  }

  async function seedCalendarIntegration(
    store: ReturnType<typeof createFileStore>,
    userId: string,
    opts?: { expiresInMs?: number; status?: "connected" | "revoked"; scopes?: string[] }
  ) {
    const now = Date.now();
    await store.saveIntegration(userId, {
      id: `int-${userId}`,
      userId,
      provider: "google",
      grantedScopes: opts?.scopes ?? ["openid", "email", CALENDAR_EVENTS_SCOPE],
      accessTokenEncrypted: encryptToken("acc-cal-1", TEST_SECRET),
      refreshTokenEncrypted: encryptToken("ref-cal-1", TEST_SECRET),
      expiresAt: new Date(now + (opts?.expiresInMs ?? 3600 * 1000)).toISOString(),
      googleEmail: "user@gmail.com",
      status: opts?.status ?? "connected",
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });
  }

  it("inserts, updates, lists upcoming, and deletes Calendar events (treating 404/410 as already gone)", async () => {
    const store = createFileStore(tmpDir);
    const userId = "cal-user-1";
    await seedCalendarIntegration(store, userId);

    const task = makeTask();
    let capturedInsertBody: Record<string, unknown> | null = null;

    const inserted = await createEvent({
      userId,
      task,
      personName: "Harshil Mathur",
      companyName: "Razorpay",
      draftSubject: "Quick note on Razorpay",
      origin: "https://overlap.app",
      store,
      authSecret: TEST_SECRET,
      fetchFn: async (input, init) => {
        assert.equal(String(input), GOOGLE_CALENDAR_EVENTS_URL);
        assert.equal(init?.method, "POST");
        capturedInsertBody = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        return new Response(
          JSON.stringify({
            id: "gcal-evt-1",
            summary: capturedInsertBody.summary,
            description: capturedInsertBody.description,
            htmlLink: "https://calendar.google.com/event?eid=1",
            start: capturedInsertBody.start,
            end: capturedInsertBody.end,
            extendedProperties: capturedInsertBody.extendedProperties,
          }),
          { status: 200 }
        );
      },
    });

    assert.equal(inserted.id, "gcal-evt-1");
    assert.equal(inserted.summary, "Follow up: Harshil Mathur (Razorpay)");
    assert.ok(inserted.description?.includes("Quick note on Razorpay"));
    assert.ok(inserted.description?.includes("https://overlap.app/track"));
    assert.equal(inserted.overlapTaskId, task.id);
    // Date-only 2026-12-15 defaults to 10:00 Asia/Kolkata for 15 minutes
    assert.deepEqual(capturedInsertBody!.start, {
      dateTime: "2026-12-15T10:00:00+05:30",
      timeZone: "Asia/Kolkata",
    });
    assert.deepEqual(capturedInsertBody!.end, {
      dateTime: "2026-12-15T10:15:00+05:30",
      timeZone: "Asia/Kolkata",
    });
    assert.deepEqual(capturedInsertBody!.reminders, {
      useDefault: false,
      overrides: [{ method: "popup", minutes: 10 }],
    });
    assert.deepEqual(capturedInsertBody!.extendedProperties, {
      private: { overlapTaskId: task.id },
    });

    // Update event
    let patchCalled = false;
    const updated = await updateEvent({
      userId,
      eventId: "gcal-evt-1",
      task: { ...task, dueAt: "2026-12-16" },
      personName: "Harshil Mathur",
      companyName: "Razorpay",
      draftSubject: "Quick note on Razorpay",
      store,
      authSecret: TEST_SECRET,
      fetchFn: async (input, init) => {
        patchCalled = true;
        assert.equal(String(input), `${GOOGLE_CALENDAR_EVENTS_URL}/gcal-evt-1`);
        assert.equal(init?.method, "PATCH");
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: "gcal-evt-1",
            summary: body.summary,
            start: body.start,
            end: body.end,
            extendedProperties: body.extendedProperties,
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(patchCalled, true);
    assert.equal(updated.start, "2026-12-16T10:00:00+05:30");

    // syncTaskToCalendar updates existing event instead of inserting
    await store.saveDraft(userId, {
      id: "draft-1",
      userId,
      personId: "harshil-mathur",
      companyId: "razorpay",
      subject: "Quick note on Razorpay",
      body: "Hi",
      status: "sent",
      createdAt: "2026-12-11T09:00:00.000Z",
      updatedAt: "2026-12-11T09:00:00.000Z",
    });
    const savedTask = await store.saveTask(userId, {
      ...task,
      calendarEventId: "gcal-evt-1",
    });
    let methodUsed = "";
    const synced = await syncTaskToCalendar({
      store,
      userId,
      task: savedTask,
      authSecret: TEST_SECRET,
      fetchFn: async (_input, init) => {
        methodUsed = init?.method ?? "GET";
        return new Response(
          JSON.stringify({
            id: "gcal-evt-1",
            summary: "Follow up: Harshil Mathur (Razorpay)",
            start: { dateTime: "2026-12-15T10:00:00+05:30" },
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(methodUsed, "PATCH");
    assert.equal(synced.action, "updated");

    // listUpcoming sends timeMin now, timeMax +14d, maxResults 50
    const nowMs = Date.UTC(2026, 11, 11, 10, 0, 0);
    const upcoming = await listUpcoming({
      userId,
      store,
      authSecret: TEST_SECRET,
      nowMs,
      fetchFn: async (input) => {
        const u = new URL(String(input));
        assert.equal(u.searchParams.get("timeMin"), new Date(nowMs).toISOString());
        assert.equal(
          u.searchParams.get("timeMax"),
          new Date(nowMs + 14 * 86400_000).toISOString()
        );
        assert.equal(u.searchParams.get("maxResults"), "50");
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "gcal-evt-1",
                summary: "Follow up: Harshil Mathur (Razorpay)",
                start: { dateTime: "2026-12-15T10:00:00+05:30" },
                extendedProperties: { private: { overlapTaskId: task.id } },
              },
            ],
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(upcoming.length, 1);
    assert.equal(upcoming[0]?.overlapTaskId, task.id);

    // deleteEvent treats 204, 404, and 410 as already gone / deleted
    const del204 = await deleteEvent({
      userId,
      eventId: "gcal-evt-1",
      store,
      authSecret: TEST_SECRET,
      fetchFn: async () => new Response(null, { status: 204 }),
    });
    assert.deepEqual(del204, { deleted: true, alreadyGone: false });

    const del404 = await deleteEvent({
      userId,
      eventId: "gcal-evt-1",
      store,
      authSecret: TEST_SECRET,
      fetchFn: async () => new Response("{}", { status: 404 }),
    });
    assert.deepEqual(del404, { deleted: true, alreadyGone: true });

    const del410 = await deleteEvent({
      userId,
      eventId: "gcal-evt-1",
      store,
      authSecret: TEST_SECRET,
      fetchFn: async () => new Response("{}", { status: 410 }),
    });
    assert.deepEqual(del410, { deleted: true, alreadyGone: true });
  });

  it("marks integration revoked and throws reconnect_required on invalid_grant or 401", async () => {
    const store = createFileStore(tmpDir);
    const userId = "cal-user-revoked";
    await seedCalendarIntegration(store, userId, { expiresInMs: 0 });

    await assert.rejects(
      () =>
        listUpcoming({
          userId,
          store,
          clientId: "cid",
          clientSecret: "csec",
          authSecret: TEST_SECRET,
          fetchFn: async (input) => {
            assert.equal(String(input), GOOGLE_TOKEN_URL);
            return new Response(JSON.stringify({ error: "invalid_grant" }), {
              status: 400,
            });
          },
        }),
      (err: unknown) =>
        err instanceof CalendarError &&
        err.code === "reconnect_required" &&
        err.status === 412
    );

    const revoked = await store.getIntegration(userId, "google");
    assert.equal(revoked?.status, "revoked");

    // 401 directly from Calendar API also marks revoked
    await seedCalendarIntegration(store, userId, { expiresInMs: 3600 * 1000 });
    await assert.rejects(
      () =>
        createEvent({
          userId,
          task: makeTask({ userId }),
          store,
          authSecret: TEST_SECRET,
          fetchFn: async () => new Response("{}", { status: 401 }),
        }),
      (err: unknown) =>
        err instanceof CalendarError &&
        err.code === "reconnect_required" &&
        err.status === 412
    );
    assert.equal((await store.getIntegration(userId, "google"))?.status, "revoked");
  });

  it("throws CALENDAR_NOT_CONNECTED when Calendar scope is missing or not connected", async () => {
    const store = createFileStore(tmpDir);
    const userId = "cal-user-missing";

    await assert.rejects(
      () => listUpcoming({ userId, store, authSecret: TEST_SECRET }),
      (err: unknown) =>
        err instanceof CalendarError &&
        err.code === "CALENDAR_NOT_CONNECTED" &&
        err.status === 412
    );

    await seedCalendarIntegration(store, userId, {
      scopes: ["openid", "email"],
    });
    await assert.rejects(
      () => listUpcoming({ userId, store, authSecret: TEST_SECRET }),
      (err: unknown) =>
        err instanceof CalendarError &&
        err.code === "CALENDAR_NOT_CONNECTED" &&
        err.status === 412
    );
  });
});
