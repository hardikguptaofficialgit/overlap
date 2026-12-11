import { randomUUID } from "node:crypto";
import {
  CalendarError,
  type CalendarEventRecord,
  computeKolkataTenAmIso,
  createEvent,
  deleteEvent,
  resolveCalendarEventWindow,
  updateEvent,
} from "@/lib/integrations/calendar";
import type { FetchLike } from "@/lib/integrations/google";
import type { OverlapStore, PersonWithCompany } from "@/lib/store";
import type { Draft, Task, TaskKind } from "@/lib/types";

export interface EnrichedTask extends Task {
  personName: string | null;
  companyName: string | null;
  draftSubject: string | null;
}

/**
 * Normalizes a task due date (`YYYY-MM-DD` -> 10:00 Asia/Kolkata or ISO timestamp).
 * Returns null when invalid.
 */
export function normalizeTaskDueAt(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    try {
      const { startDateTime } = resolveCalendarEventWindow(trimmed);
      return new Date(startDateTime).toISOString();
    } catch {
      return null;
    }
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

export async function resolveTaskCalendarContext({
  store,
  userId,
  task,
}: {
  store: OverlapStore;
  userId: string;
  task: Task;
}): Promise<{
  personName: string | null;
  companyName: string | null;
  draftSubject: string | null;
}> {
  const [personRecord, draft] = await Promise.all([
    task.personId ? store.getPerson(task.personId) : Promise.resolve(null),
    task.draftId ? store.getDraft(userId, task.draftId) : Promise.resolve(null),
  ]);

  let companyName = personRecord?.company.name ?? null;
  if (!companyName && draft?.companyId) {
    const company = await store.getCompany(draft.companyId);
    companyName = company?.name ?? null;
  }

  return {
    personName: personRecord?.person.name ?? null,
    companyName,
    draftSubject: draft?.subject?.trim() || null,
  };
}

/**
 * Adds or updates a task on Google Calendar (idempotent: updates if `calendarEventId`
 * already exists; falls back to insert if Google returns 404/410).
 */
export async function syncTaskToCalendar({
  store,
  userId,
  task,
  origin,
  fetchFn,
  authSecret,
  nowMs = Date.now(),
}: {
  store: OverlapStore;
  userId: string;
  task: Task;
  origin?: string | null;
  fetchFn?: FetchLike;
  authSecret?: string;
  nowMs?: number;
}): Promise<{
  task: Task;
  event: CalendarEventRecord;
  action: "created" | "updated";
}> {
  const context = await resolveTaskCalendarContext({ store, userId, task });

  let event: CalendarEventRecord;
  let action: "created" | "updated";

  if (task.calendarEventId) {
    try {
      event = await updateEvent({
        userId,
        eventId: task.calendarEventId,
        task,
        ...context,
        origin,
        store,
        fetchFn,
        authSecret,
        nowMs,
      });
      action = "updated";
    } catch (err) {
      if (err instanceof CalendarError && err.code === "EVENT_NOT_FOUND") {
        event = await createEvent({
          userId,
          task,
          ...context,
          origin,
          store,
          fetchFn,
          authSecret,
          nowMs,
        });
        action = "created";
      } else {
        throw err;
      }
    }
  } else {
    event = await createEvent({
      userId,
      task,
      ...context,
      origin,
      store,
      fetchFn,
      authSecret,
      nowMs,
    });
    action = "created";
  }

  const updatedTask = await store.saveTask(userId, {
    ...task,
    calendarEventId: event.id,
    calendarSyncedAt: new Date(nowMs).toISOString(),
  });

  return { task: updatedTask, event, action };
}

/** Removes a task's Google Calendar event (404/410 treated as gone) and clears sync metadata. */
export async function removeTaskFromCalendar({
  store,
  userId,
  task,
  fetchFn,
  authSecret,
  nowMs = Date.now(),
}: {
  store: OverlapStore;
  userId: string;
  task: Task;
  fetchFn?: FetchLike;
  authSecret?: string;
  nowMs?: number;
}): Promise<Task> {
  if (task.calendarEventId) {
    await deleteEvent({
      userId,
      eventId: task.calendarEventId,
      store,
      fetchFn,
      authSecret,
      nowMs,
    });
  }

  return store.saveTask(userId, {
    ...task,
    calendarEventId: null,
    calendarSyncedAt: null,
  });
}

/**
 * Marks a task as done, best-effort deleting any linked Google Calendar event
 * and clearing calendar sync metadata so list_calendar_events no longer shows it.
 */
export async function completeTask({
  store,
  userId,
  taskId,
  fetchFn,
  authSecret,
  nowMs = Date.now(),
}: {
  store: OverlapStore;
  userId: string;
  taskId: string;
  fetchFn?: FetchLike;
  authSecret?: string;
  nowMs?: number;
}): Promise<Task | null> {
  const existing = await store.getTask(userId, taskId);
  if (!existing) return null;

  if (existing.calendarEventId) {
    try {
      await deleteEvent({
        userId,
        eventId: existing.calendarEventId,
        store,
        fetchFn,
        authSecret,
        nowMs,
      });
    } catch {
      // Best-effort calendar cleanup; task completion still clears the link
    }
  }

  return store.saveTask(userId, {
    ...existing,
    status: "done",
    calendarEventId: null,
    calendarSyncedAt: null,
  });
}

/**
 * Idempotently creates open Day-3 and Day-7 follow-up tasks when a draft moves to Sent.
 * When the user's `autoCalendar` setting is enabled, best-effort adds them to Calendar.
 */
export async function ensureFollowUpTasksForSentDraft({
  store,
  userId,
  draft,
  sentAtIso,
  origin,
  fetchFn,
}: {
  store: OverlapStore;
  userId: string;
  draft: Draft;
  sentAtIso: string;
  origin?: string | null;
  fetchFn?: FetchLike;
}): Promise<Task[]> {
  const [existingTasks, personRecord, settings] = await Promise.all([
    store.listTasks(userId),
    store.getPerson(draft.personId),
    store.getUserSettings(userId),
  ]);

  const draftTasks = existingTasks.filter((t) => t.draftId === draft.id);
  const personName = personRecord?.person.name ?? null;
  const companyName = personRecord?.company.name ?? null;
  const targetLabel =
    personName && companyName
      ? `${personName} (${companyName})`
      : personName ?? draft.subject;

  const specs: Array<{ day: 3 | 7; kind: Extract<TaskKind, "followup_day3" | "followup_day7"> }> = [
    { day: 3, kind: "followup_day3" },
    { day: 7, kind: "followup_day7" },
  ];

  const created: Task[] = [];
  for (const spec of specs) {
    const existing = draftTasks.find((t) => t.kind === spec.kind);
    if (existing) {
      continue;
    }

    const task: Task = {
      id: randomUUID(),
      userId,
      draftId: draft.id,
      personId: draft.personId,
      title: `Day ${spec.day} follow-up: ${targetLabel}`,
      notes: draft.subject.trim() ? `Draft: ${draft.subject.trim()}` : "",
      dueAt: computeKolkataTenAmIso(sentAtIso, spec.day),
      kind: spec.kind,
      status: "open",
      calendarEventId: null,
      calendarSyncedAt: null,
      createdAt: sentAtIso,
    };

    const saved = await store.saveTask(userId, task);
    if (settings.autoCalendar) {
      try {
        const synced = await syncTaskToCalendar({
          store,
          userId,
          task: saved,
          origin,
          fetchFn,
        });
        created.push(synced.task);
        continue;
      } catch {
        // Best-effort auto-calendar should never block sending
      }
    }
    created.push(saved);
  }

  return created;
}

/**
 * Cancels open Day-3 / Day-7 follow-up tasks when a draft moves to Replied (or back to Drafted),
 * best-effort removing any synced Google Calendar events first.
 */
export async function cancelOpenFollowUpTasksForDraft({
  store,
  userId,
  draftId,
  fetchFn,
}: {
  store: OverlapStore;
  userId: string;
  draftId: string;
  fetchFn?: FetchLike;
}): Promise<number> {
  const existingTasks = await store.listTasks(userId);
  const toCancel = existingTasks.filter(
    (t) =>
      t.draftId === draftId &&
      t.status === "open" &&
      (t.kind === "followup_day3" || t.kind === "followup_day7")
  );

  let cancelled = 0;
  for (const task of toCancel) {
    if (task.calendarEventId) {
      try {
        await deleteEvent({
          userId,
          eventId: task.calendarEventId,
          store,
          fetchFn,
        });
      } catch {
        // Best-effort calendar cleanup
      }
    }
    const deleted = await store.deleteTask(userId, task.id);
    if (deleted) cancelled += 1;
  }

  return cancelled;
}

/** Attaches person, company, and draft subject labels to tasks for UI/API display. */
export function enrichTasks({
  tasks,
  drafts,
  peopleMap,
}: {
  tasks: Task[];
  drafts: Draft[];
  peopleMap: Map<string, PersonWithCompany>;
}): EnrichedTask[] {
  const draftMap = new Map(drafts.map((d) => [d.id, d]));
  return tasks.map((task) => {
    const personRecord = task.personId ? peopleMap.get(task.personId) : undefined;
    const draft = task.draftId ? draftMap.get(task.draftId) : undefined;
    return {
      ...task,
      personName: personRecord?.person.name ?? null,
      companyName: personRecord?.company.name ?? null,
      draftSubject: draft?.subject?.trim() || null,
    };
  });
}
