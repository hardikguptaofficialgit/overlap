import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CalendarEventRecord } from "@/lib/integrations/calendar";
import type { EnrichedPendingSend } from "@/lib/mcp/agent-requests";
import type { BoardCard, BoardState } from "@/lib/outreach/board";
import type { EnrichedTask } from "@/lib/tasks/tasks";
import type { OutreachEvent } from "@/lib/types";
import { buildTodayBuckets } from "./buckets";

function makeCard(
  overrides: Partial<BoardCard> & { draftId: string; personName: string }
): BoardCard {
  return {
    column: "sent",
    personId: overrides.draftId,
    companyId: "c1",
    personRole: "Founder",
    companyName: "Acme",
    toEmail: "founder@acme.com",
    subject: "Quick hello",
    tone: "short",
    engine: "template",
    followUpOfDraftId: null,
    followUpDraftIds: [],
    sentAt: "2026-12-01T05:00:00.000Z",
    repliedAt: null,
    meetingBookedAt: null,
    threadId: null,
    replyFrom: null,
    openCount: 0,
    updatedAt: "2026-12-01T05:00:00.000Z",
    followUp: null,
    nextFollowUpTask: null,
    latestNote: null,
    notes: [],
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<EnrichedTask> & { id: string; dueAt: string }
): EnrichedTask {
  return {
    userId: "u1",
    draftId: null,
    personId: null,
    title: "Follow up",
    notes: "",
    kind: "custom",
    status: "open",
    calendarEventId: null,
    calendarSyncedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    personName: null,
    companyName: null,
    draftSubject: null,
    ...overrides,
  };
}

function makePending(
  overrides: Partial<EnrichedPendingSend> & { id: string; createdAt: string }
): EnrichedPendingSend {
  return {
    userId: "u1",
    draftId: "d1",
    to: "founder@acme.com",
    subject: "Hello",
    status: "pending",
    tokenId: "tok1",
    body: "Body",
    personName: "Founder",
    companyName: "Acme",
    ...overrides,
  };
}

describe("lib/today/buckets", () => {
  // 2026-12-10T05:00:00Z == 2026-12-10 10:30 Asia/Kolkata
  const now = "2026-12-10T05:00:00.000Z";

  it("sorts overdue follow-ups before due-today and excludes future/completed cards", () => {
    const sent: BoardCard[] = [
      // Due later today (sent Dec 7 12:00Z -> Day 3 due Dec 10 12:00Z, same Kolkata date Dec 10)
      makeCard({
        draftId: "d-today",
        personName: "Bina",
        sentAt: "2026-12-07T12:00:00.000Z",
      }),
      // Overdue by 2 days (sent Dec 5 -> Day 3 due Dec 8)
      makeCard({
        draftId: "d-overdue-older",
        personName: "Aarav",
        sentAt: "2026-12-05T05:00:00.000Z",
      }),
      // Overdue by 1 day (sent Dec 6 -> Day 3 due Dec 9)
      makeCard({
        draftId: "d-overdue-newer",
        personName: "Chetan",
        sentAt: "2026-12-06T05:00:00.000Z",
      }),
      // Future (sent Dec 9 -> Day 3 due Dec 12)
      makeCard({
        draftId: "d-future",
        personName: "Diya",
        sentAt: "2026-12-09T05:00:00.000Z",
      }),
      // Completed (2 follow-ups drafted)
      makeCard({
        draftId: "d-done",
        personName: "Esha",
        sentAt: "2026-12-01T05:00:00.000Z",
        followUpDraftIds: ["fu1", "fu2"],
      }),
    ];

    const board: BoardState = {
      columns: { drafted: [], sent, replied: [] },
      counts: { drafted: 0, sent: sent.length, replied: 0, total: sent.length },
    };

    const buckets = buildTodayBuckets({
      board,
      events: [],
      tasks: [],
      pendingSends: [],
      now,
    });

    assert.deepEqual(
      buckets.followUps.map((f) => ({
        id: f.card.draftId,
        urgency: f.urgency,
      })),
      [
        { id: "d-overdue-older", urgency: "overdue" },
        { id: "d-overdue-newer", urgency: "overdue" },
        { id: "d-today", urgency: "due_today" },
      ]
    );
  });

  it("filters out replied cards with later user actions and sorts oldest waiting reply first", () => {
    const replied: BoardCard[] = [
      makeCard({
        draftId: "r-newer",
        column: "replied",
        personName: "Rohan",
        repliedAt: "2026-12-09T10:00:00.000Z",
      }),
      makeCard({
        draftId: "r-older",
        column: "replied",
        personName: "Meera",
        repliedAt: "2026-12-08T10:00:00.000Z",
      }),
      makeCard({
        draftId: "r-noted",
        column: "replied",
        personName: "Kabir",
        repliedAt: "2026-12-07T10:00:00.000Z",
      }),
      makeCard({
        draftId: "r-meeting",
        column: "replied",
        personName: "Neha",
        repliedAt: "2026-12-07T10:00:00.000Z",
        meetingBookedAt: "2026-12-08T09:00:00.000Z",
      }),
    ];

    const events: OutreachEvent[] = [
      // Reply event with a note at the exact reply time does NOT suppress r-older
      {
        id: "ev-reply-older",
        userId: "u1",
        draftId: "r-older",
        personId: "r-older",
        companyId: "c1",
        status: "replied",
        note: "Said ping me Friday",
        occurredAt: "2026-12-08T10:00:00.000Z",
      },
      // Later note after reply suppresses r-noted
      {
        id: "ev-later-note",
        userId: "u1",
        draftId: "r-noted",
        personId: "r-noted",
        companyId: "c1",
        status: "note",
        note: "Sent calendar invite",
        occurredAt: "2026-12-08T12:00:00.000Z",
      },
    ];

    const board: BoardState = {
      columns: { drafted: [], sent: [], replied },
      counts: {
        drafted: 0,
        sent: 0,
        replied: replied.length,
        total: replied.length,
      },
    };

    const buckets = buildTodayBuckets({
      board,
      events,
      tasks: [],
      pendingSends: [],
      now,
    });

    assert.deepEqual(
      buckets.replies.map((r) => r.card.draftId),
      ["r-older", "r-newer"]
    );
  });

  it("sorts pending approvals oldest first, filters tasks to overdue/today, and filters calendar events to today", () => {
    const board: BoardState = {
      columns: { drafted: [], sent: [], replied: [] },
      counts: { drafted: 0, sent: 0, replied: 0, total: 0 },
    };

    const pendingSends: EnrichedPendingSend[] = [
      makePending({ id: "p-new", createdAt: "2026-12-10T04:00:00.000Z" }),
      makePending({ id: "p-old", createdAt: "2026-12-09T12:00:00.000Z" }),
      makePending({
        id: "p-sent",
        createdAt: "2026-12-08T12:00:00.000Z",
        status: "sent",
      }),
    ];

    const tasks: EnrichedTask[] = [
      makeTask({
        id: "t-today",
        title: "Today task",
        dueAt: "2026-12-10T04:30:00.000Z",
      }),
      makeTask({
        id: "t-overdue",
        title: "Overdue task",
        dueAt: "2026-12-09T04:30:00.000Z",
      }),
      makeTask({
        id: "t-future",
        title: "Future task",
        dueAt: "2026-12-11T04:30:00.000Z",
      }),
      makeTask({
        id: "t-done",
        title: "Done task",
        dueAt: "2026-12-10T04:30:00.000Z",
        status: "done",
      }),
    ];

    const calendarEvents: CalendarEventRecord[] = [
      {
        id: "ev-tomorrow",
        summary: "Tomorrow call",
        description: null,
        htmlLink: null,
        start: "2026-12-11T10:00:00+05:30",
        end: "2026-12-11T10:15:00+05:30",
        overlapTaskId: null,
      },
      {
        id: "ev-today-2",
        summary: "Afternoon sync",
        description: null,
        htmlLink: null,
        start: "2026-12-10T15:00:00+05:30",
        end: "2026-12-10T15:15:00+05:30",
        overlapTaskId: null,
      },
      {
        id: "ev-today-1",
        summary: "Morning follow-up",
        description: null,
        htmlLink: null,
        start: "2026-12-10T11:00:00+05:30",
        end: "2026-12-10T11:15:00+05:30",
        overlapTaskId: null,
      },
    ];

    const buckets = buildTodayBuckets({
      board,
      events: [],
      tasks,
      pendingSends,
      calendarEvents,
      now,
    });

    assert.deepEqual(
      buckets.approvals.map((a) => a.id),
      ["p-old", "p-new"]
    );
    assert.deepEqual(
      buckets.tasks.map((t) => ({ id: t.task.id, isOverdue: t.isOverdue })),
      [
        { id: "t-overdue", isOverdue: true },
        { id: "t-today", isOverdue: false },
      ]
    );
    assert.deepEqual(
      buckets.calendarEvents.map((e) => e.id),
      ["ev-today-1", "ev-today-2"]
    );
    assert.equal(buckets.counts.totalActionItems, 6);
  });
});
