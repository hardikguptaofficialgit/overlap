import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  CALENDAR_EVENTS_SCOPE,
  encryptToken,
} from "@/lib/integrations/google";
import { markDraftReplied, markDraftSent } from "@/lib/outreach/board";
import { createFileStore } from "@/lib/store";
import { completeTask, ensureFollowUpTasksForSentDraft } from "./tasks";

const TEST_SECRET = "tasks-test-auth-secret-1234567890";

describe("lib/tasks/tasks", () => {
  let tmpDir: string;

  before(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-tasks-test-"));
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("auto-creates Day-3 and Day-7 follow-up tasks idempotently on Sent and cancels open tasks on Replied", async () => {
    const store = createFileStore(tmpDir);
    const userId = "tasks-user-1";
    const draftId = "draft-tasks-1";
    const sentAt = "2026-12-10T10:00:00.000Z"; // 15:30 IST on Dec 10

    await store.saveDraft(userId, {
      id: draftId,
      userId,
      personId: "harshil-mathur",
      companyId: "razorpay",
      subject: "Quick note on Razorpay",
      body: "Hi Harshil, ...",
      status: "draft",
      createdAt: "2026-12-10T09:00:00.000Z",
      updatedAt: "2026-12-10T09:00:00.000Z",
    });

    await markDraftSent({
      store,
      userId,
      draftId,
      now: sentAt,
    });

    let tasks = await store.listTasks(userId);
    assert.equal(tasks.length, 2);
    const day3 = tasks.find((t) => t.kind === "followup_day3");
    const day7 = tasks.find((t) => t.kind === "followup_day7");
    assert.ok(day3);
    assert.ok(day7);
    assert.equal(day3.status, "open");
    assert.equal(day7.status, "open");
    // 10:00 Asia/Kolkata = 04:30 UTC
    assert.equal(day3.dueAt, "2026-12-13T04:30:00.000Z");
    assert.equal(day7.dueAt, "2026-12-17T04:30:00.000Z");
    assert.ok(day3.title.includes("Harshil Mathur"));
    assert.ok(day3.title.includes("Razorpay"));

    // Calling again is idempotent (no duplicates)
    const draft = (await store.getDraft(userId, draftId))!;
    const secondRun = await ensureFollowUpTasksForSentDraft({
      store,
      userId,
      draft,
      sentAtIso: sentAt,
    });
    assert.equal(secondRun.length, 0);
    tasks = await store.listTasks(userId);
    assert.equal(tasks.length, 2);

    // Add a custom task and mark Day 3 done with a calendarEventId
    await store.saveTask(userId, {
      ...day3,
      status: "done",
    });
    await store.saveTask(userId, {
      ...day7,
      calendarEventId: "evt-day7",
      calendarSyncedAt: sentAt,
    });
    await store.saveTask(userId, {
      id: "custom-task-1",
      userId,
      draftId: null,
      personId: "harshil-mathur",
      title: "Read Razorpay blog post",
      notes: "",
      dueAt: "2026-12-12T04:30:00.000Z",
      kind: "custom",
      status: "open",
      calendarEventId: null,
      calendarSyncedAt: null,
      createdAt: sentAt,
    });

    const deletedEventUrls: string[] = [];
    await markDraftReplied({
      store,
      userId,
      draftId,
      now: "2026-12-11T12:00:00.000Z",
      fetchFn: async (input, init) => {
        if ((init?.method ?? "GET").toUpperCase() === "DELETE") {
          deletedEventUrls.push(String(input));
        }
        return new Response(null, { status: 204 });
      },
    });

    // Wait: getAccessToken in deleteEvent requires integration; without integration, deleteEvent throws not_connected and is swallowed cleanly.
    tasks = await store.listTasks(userId);
    assert.equal(
      tasks.some((t) => t.id === day7.id),
      false,
      "Open Day-7 follow-up task must be cancelled on reply"
    );
    assert.equal(
      tasks.some((t) => t.id === day3.id && t.status === "done"),
      true,
      "Already-done follow-up task must remain"
    );
    assert.equal(
      tasks.some((t) => t.id === "custom-task-1"),
      true,
      "Custom task must remain untouched"
    );
    assert.equal(deletedEventUrls.length, 0);
  });

  it("auto-adds follow-up tasks to Calendar when autoCalendar is enabled and removes Calendar events on reply", async () => {
    const prevSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = TEST_SECRET;
    try {
      const store = createFileStore(tmpDir);
      const userId = "tasks-user-autocal";
      const nowIso = new Date().toISOString();

      await store.saveUserSettings(userId, { autoCalendar: true });
      await store.saveIntegration(userId, {
        id: "int-autocal",
        userId,
        provider: "google",
        grantedScopes: ["openid", "email", CALENDAR_EVENTS_SCOPE],
        accessTokenEncrypted: encryptToken("acc-autocal", TEST_SECRET),
        refreshTokenEncrypted: encryptToken("ref-autocal", TEST_SECRET),
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        googleEmail: "user@example.com",
        status: "connected",
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      await store.saveDraft(userId, {
        id: "draft-autocal-1",
        userId,
        personId: "harshil-mathur",
        companyId: "razorpay",
        subject: "AutoCal test",
        body: "Hi Harshil",
        status: "draft",
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      let insertCount = 0;
      let deleteCount = 0;
      const mockFetch: typeof fetch = async (_input, init) => {
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST") {
          insertCount += 1;
          return new Response(
            JSON.stringify({
              id: `cal-auto-${insertCount}`,
              summary: "Follow up",
              start: { dateTime: nowIso },
              end: { dateTime: nowIso },
            }),
            { status: 200 }
          );
        }
        if (method === "DELETE") {
          deleteCount += 1;
          return new Response(null, { status: 204 });
        }
        return new Response("{}", { status: 200 });
      };

      await markDraftSent({
        store,
        userId,
        draftId: "draft-autocal-1",
        origin: "https://overlap.local",
        fetchFn: mockFetch,
        now: nowIso,
      });

      assert.equal(insertCount, 2);
      const tasksAfterSend = await store.listTasks(userId);
      assert.equal(tasksAfterSend.length, 2);
      assert.ok(tasksAfterSend.every((t) => Boolean(t.calendarEventId)));

      await markDraftReplied({
        store,
        userId,
        draftId: "draft-autocal-1",
        fetchFn: mockFetch,
        now: nowIso,
      });

      assert.equal(deleteCount, 2);
      assert.equal((await store.listTasks(userId)).length, 0);
    } finally {
      if (prevSecret === undefined) {
        delete process.env.AUTH_SECRET;
      } else {
        process.env.AUTH_SECRET = prevSecret;
      }
    }
  });

  it("completeTask deletes linked Google Calendar event and clears calendarEventId", async () => {
    const prevSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = TEST_SECRET;
    try {
      const store = createFileStore(tmpDir);
      const userId = "tasks-user-complete";
      const nowIso = new Date().toISOString();

      await store.saveIntegration(userId, {
        id: "int-complete",
        userId,
        provider: "google",
        grantedScopes: ["openid", "email", CALENDAR_EVENTS_SCOPE],
        accessTokenEncrypted: encryptToken("acc-complete", TEST_SECRET),
        refreshTokenEncrypted: encryptToken("ref-complete", TEST_SECRET),
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        googleEmail: "user@example.com",
        status: "connected",
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      await store.saveTask(userId, {
        id: "task-cal-done",
        userId,
        draftId: null,
        personId: "harshil-mathur",
        title: "Follow up Harshil",
        notes: "",
        dueAt: "2026-12-20T04:30:00.000Z",
        kind: "custom",
        status: "open",
        calendarEventId: "evt-to-delete-1",
        calendarSyncedAt: nowIso,
        createdAt: nowIso,
      });

      const deletedUrls: string[] = [];
      const mockFetch: typeof fetch = async (input, init) => {
        if ((init?.method ?? "GET").toUpperCase() === "DELETE") {
          deletedUrls.push(String(input));
          return new Response(null, { status: 204 });
        }
        return new Response("{}", { status: 200 });
      };

      const completed = await completeTask({
        store,
        userId,
        taskId: "task-cal-done",
        fetchFn: mockFetch,
      });
      assert.ok(completed);
      assert.equal(completed.status, "done");
      assert.equal(completed.calendarEventId, null);
      assert.equal(completed.calendarSyncedAt, null);
      assert.equal(deletedUrls.length, 1);
      assert.ok(deletedUrls[0]!.endsWith("/evt-to-delete-1"));
    } finally {
      if (prevSecret === undefined) {
        delete process.env.AUTH_SECRET;
      } else {
        process.env.AUTH_SECRET = prevSecret;
      }
    }
  });
});
