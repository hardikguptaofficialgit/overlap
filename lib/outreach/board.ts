import { randomUUID } from "node:crypto";
import {
  type FollowUpDay,
  generateFollowUpWithAi,
} from "@/lib/ai/follow-up";
import type { FactCheckResult } from "@/lib/draft/factcheck";
import type { FetchLike } from "@/lib/integrations/google";
import type { OverlapStore, PersonWithCompany } from "@/lib/store";
import {
  cancelOpenFollowUpTasksForDraft,
  ensureFollowUpTasksForSentDraft,
} from "@/lib/tasks/tasks";
import type {
  Draft,
  EmailOpenRecord,
  OutreachEvent,
  SentEmailRecord,
  Task,
  TaskKind,
} from "@/lib/types";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const FOLLOW_UP_DAY_1 = 3;
export const FOLLOW_UP_DAY_2 = 7;

export class FollowUpError extends Error {
  readonly code: "NOT_SENT" | "ALREADY_REPLIED";
  readonly status: number;

  constructor(
    code: "NOT_SENT" | "ALREADY_REPLIED",
    status: number,
    message: string
  ) {
    super(message);
    this.name = "FollowUpError";
    this.code = code;
    this.status = status;
  }
}

export type BoardColumnId = "drafted" | "sent" | "replied";

export interface FollowUpSchedule {
  step: 3 | 7;
  day3At: string;
  day7At: string;
  nextDueAt: string;
  isDue: boolean;
  isOverdue: boolean;
  daysUntil: number;
  overdueDays: number;
  tag: string;
  completed: boolean;
}

export interface BoardNoteItem {
  id: string;
  status: OutreachEvent["status"];
  note: string;
  occurredAt: string;
}

export interface BoardFollowUpTaskSummary {
  id: string;
  title: string;
  dueAt: string;
  kind: TaskKind;
  calendarEventId: string | null;
}

export interface BoardCard {
  draftId: string;
  column: BoardColumnId;
  personId: string;
  companyId: string;
  personName: string;
  personRole: string;
  companyName: string;
  toEmail: string | null;
  subject: string;
  tone: Draft["tone"] | null;
  engine: Draft["engine"] | null;
  followUpOfDraftId: string | null;
  followUpDraftIds: string[];
  sentAt: string | null;
  repliedAt: string | null;
  meetingBookedAt: string | null;
  threadId: string | null;
  replyFrom: string | null;
  openCount: number;
  updatedAt: string;
  followUp: FollowUpSchedule | null;
  nextFollowUpTask: BoardFollowUpTaskSummary | null;
  latestNote: string | null;
  notes: BoardNoteItem[];
}

export interface BoardState {
  columns: {
    drafted: BoardCard[];
    sent: BoardCard[];
    replied: BoardCard[];
  };
  counts: {
    drafted: number;
    sent: number;
    replied: number;
    total: number;
  };
}

function toMs(value: Date | string | number | undefined): number {
  if (value === undefined) return Date.now();
  if (typeof value === "number") return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? Date.now() : date.getTime();
}

function toIso(value: Date | string | number | undefined): string {
  return new Date(toMs(value)).toISOString();
}

/**
 * Computes Day-3 and Day-7 follow-up due status for a Sent outreach card.
 * Pure function with injectable `now` clock for deterministic testing.
 */
export function computeFollowUpStatus({
  sentAt,
  now,
  followUpCount = 0,
}: {
  sentAt: string | null | undefined;
  now?: Date | string | number;
  followUpCount?: number;
}): FollowUpSchedule | null {
  if (!sentAt) return null;
  const sentMs = new Date(sentAt).getTime();
  if (Number.isNaN(sentMs)) return null;

  const nowMs = toMs(now);
  const day3Ms = sentMs + FOLLOW_UP_DAY_1 * DAY_MS;
  const day7Ms = sentMs + FOLLOW_UP_DAY_2 * DAY_MS;
  const day3At = new Date(day3Ms).toISOString();
  const day7At = new Date(day7Ms).toISOString();

  if (followUpCount >= 2) {
    return {
      step: 7,
      day3At,
      day7At,
      nextDueAt: day7At,
      isDue: false,
      isOverdue: false,
      daysUntil: 0,
      overdueDays: 0,
      tag: "Follow-ups drafted",
      completed: true,
    };
  }

  const step: 3 | 7 = followUpCount === 1 ? 7 : 3;
  const targetMs = step === 7 ? day7Ms : day3Ms;
  const nextDueAt = step === 7 ? day7At : day3At;

  if (nowMs >= targetMs) {
    const overdueDays = Math.max(0, Math.floor((nowMs - targetMs) / DAY_MS));
    return {
      step,
      day3At,
      day7At,
      nextDueAt,
      isDue: true,
      isOverdue: true,
      daysUntil: 0,
      overdueDays,
      tag: "Follow-up due",
      completed: false,
    };
  }

  const daysUntil = Math.max(1, Math.ceil((targetMs - nowMs) / DAY_MS));
  return {
    step,
    day3At,
    day7At,
    nextDueAt,
    isDue: false,
    isOverdue: false,
    daysUntil,
    overdueDays: 0,
    tag: daysUntil === 1 ? "Due in 1 day" : `Due in ${daysUntil} days`,
    completed: false,
  };
}

function resolveColumnForDraft(draft: Draft): BoardColumnId {
  if (draft.status === "replied") return "replied";
  if (draft.status === "sent") return "sent";
  return "drafted";
}

/** Filters out orphan drafts whose founder or company no longer exists. */
export function filterActiveDrafts(
  drafts: Draft[],
  peopleMap: Map<string, PersonWithCompany>
): Draft[] {
  return drafts.filter((draft) => {
    const record = peopleMap.get(draft.personId);
    return Boolean(record && record.company.id === draft.companyId);
  });
}

function selectNextFollowUpTask(
  draftOpenTasks: Task[],
  followUp: FollowUpSchedule | null
): Task | null {
  if (draftOpenTasks.length === 0) return null;
  if (followUp?.step === 7) {
    return (
      draftOpenTasks.find((t) => t.kind === "followup_day7") ??
      draftOpenTasks.find((t) => t.kind !== "followup_day3") ??
      null
    );
  }
  if (followUp?.step === 3) {
    return (
      draftOpenTasks.find((t) => t.kind === "followup_day3") ??
      draftOpenTasks[0] ??
      null
    );
  }
  return draftOpenTasks[0] ?? null;
}

/**
 * Builds the 3-column outreach board (Drafted, Sent, Replied) from user drafts
 * and outreach events, sorting overdue Sent follow-ups first.
 */
export function buildBoardState({
  drafts,
  events,
  peopleMap,
  sentEmails = [],
  emailOpens = [],
  tasks = [],
  now,
}: {
  drafts: Draft[];
  events: OutreachEvent[];
  peopleMap: Map<string, PersonWithCompany>;
  sentEmails?: SentEmailRecord[];
  emailOpens?: EmailOpenRecord[];
  tasks?: Task[];
  now?: Date | string | number;
}): BoardState {
  const activeDrafts = filterActiveDrafts(drafts, peopleMap);
  const eventsByDraft = new Map<string, OutreachEvent[]>();
  const childFollowUpsByParent = new Map<string, string[]>();
  const sentEmailByDraft = new Map<string, SentEmailRecord>();
  const openCountByDraft = new Map<string, number>();
  const openTasksByDraft = new Map<string, Task[]>();

  for (const task of tasks) {
    if (!task.draftId || task.status !== "open") continue;
    const list = openTasksByDraft.get(task.draftId) ?? [];
    list.push(task);
    openTasksByDraft.set(task.draftId, list);
  }
  for (const list of openTasksByDraft.values()) {
    list.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }

  for (const se of sentEmails) {
    sentEmailByDraft.set(se.draftId, se);
  }
  for (const open of emailOpens) {
    openCountByDraft.set(
      open.draftId,
      (openCountByDraft.get(open.draftId) ?? 0) + 1
    );
  }

  for (const draft of activeDrafts) {
    if (draft.followUpOfDraftId) {
      const list = childFollowUpsByParent.get(draft.followUpOfDraftId) ?? [];
      list.push(draft.id);
      childFollowUpsByParent.set(draft.followUpOfDraftId, list);
    }
  }

  for (const event of events) {
    if (!event.draftId) continue;
    const list = eventsByDraft.get(event.draftId) ?? [];
    list.push(event);
    eventsByDraft.set(event.draftId, list);
  }

  for (const list of eventsByDraft.values()) {
    list.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  }

  const drafted: BoardCard[] = [];
  const sent: BoardCard[] = [];
  const replied: BoardCard[] = [];

  for (const draft of activeDrafts) {
    const draftEvents = eventsByDraft.get(draft.id) ?? [];
    const column = resolveColumnForDraft(draft);
    const personRecord = peopleMap.get(draft.personId)!;

    const sentEvents = draftEvents.filter((e) => e.status === "sent");
    const repliedEvents = draftEvents.filter((e) => e.status === "replied");
    const followUpEvents = draftEvents.filter(
      (e) => e.status === "followup_drafted"
    );
    const meetingEvents = draftEvents.filter(
      (e) => e.status === "meeting_booked"
    );

    const sentRecord = sentEmailByDraft.get(draft.id) ?? null;

    // Derive sentAt / repliedAt from the draft as single source of truth after any move
    const sentAt =
      column === "drafted"
        ? null
        : (draft.sentAt ??
            sentRecord?.sentAt ??
            (sentEvents.length > 0
              ? sentEvents[sentEvents.length - 1]!.occurredAt
              : null));
    const repliedAt =
      column !== "replied"
        ? null
        : (draft.repliedAt ??
            sentRecord?.repliedAt ??
            (repliedEvents.length > 0
              ? repliedEvents[repliedEvents.length - 1]!.occurredAt
              : null));

    const latestMeetingEvent =
      column === "replied" && meetingEvents.length > 0
        ? meetingEvents[meetingEvents.length - 1]!
        : null;
    const meetingBookedAt =
      latestMeetingEvent &&
      (!repliedAt || latestMeetingEvent.occurredAt >= repliedAt)
        ? latestMeetingEvent.occurredAt
        : null;

    const followUpDraftIds = childFollowUpsByParent.get(draft.id) ?? [];
    const followUpCount = Math.max(
      followUpDraftIds.length,
      followUpEvents.length
    );

    const followUp =
      column === "sent"
        ? computeFollowUpStatus({ sentAt, now, followUpCount })
        : null;

    const notes: BoardNoteItem[] = draftEvents
      .filter((e) => e.note.trim().length > 0)
      .map((e) => ({
        id: e.id,
        status: e.status,
        note: e.note.trim(),
        occurredAt: e.occurredAt,
      }))
      .reverse();

    const openCount = openCountByDraft.get(draft.id) ?? 0;
    const firstOpenTask =
      column === "sent"
        ? selectNextFollowUpTask(openTasksByDraft.get(draft.id) ?? [], followUp)
        : null;

    const card: BoardCard = {
      draftId: draft.id,
      column,
      personId: draft.personId,
      companyId: draft.companyId,
      personName: personRecord?.person.name ?? draft.personId,
      personRole: personRecord?.person.role ?? "",
      companyName: personRecord?.company.name ?? draft.companyId,
      toEmail: sentRecord?.toEmail ?? draft.toEmail ?? personRecord?.person.email ?? null,
      subject: draft.subject.trim() || "Untitled draft",
      tone: draft.tone ?? null,
      engine: draft.engine ?? null,
      followUpOfDraftId: draft.followUpOfDraftId ?? null,
      followUpDraftIds,
      sentAt,
      repliedAt,
      meetingBookedAt,
      threadId: column === "drafted" ? null : (sentRecord?.threadId ?? null),
      replyFrom: column === "replied" ? (sentRecord?.replyFrom ?? null) : null,
      openCount,
      updatedAt: draft.updatedAt,
      followUp,
      nextFollowUpTask: firstOpenTask
        ? {
            id: firstOpenTask.id,
            title: firstOpenTask.title,
            dueAt: firstOpenTask.dueAt,
            kind: firstOpenTask.kind,
            calendarEventId: firstOpenTask.calendarEventId,
          }
        : null,
      latestNote: notes[0]?.note ?? null,
      notes,
    };

    if (column === "sent") {
      sent.push(card);
    } else if (column === "replied") {
      replied.push(card);
    } else {
      drafted.push(card);
    }
  }

  drafted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  // Overdue Sent cards sort first, then soonest upcoming due date
  sent.sort((a, b) => {
    const aDue = a.followUp?.isDue ? 0 : 1;
    const bDue = b.followUp?.isDue ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;

    const aNext = a.followUp?.nextDueAt ?? a.sentAt ?? a.updatedAt;
    const bNext = b.followUp?.nextDueAt ?? b.sentAt ?? b.updatedAt;
    const dueCmp = aNext.localeCompare(bNext);
    if (dueCmp !== 0) return dueCmp;

    return b.updatedAt.localeCompare(a.updatedAt);
  });

  replied.sort((a, b) =>
    (b.repliedAt ?? b.updatedAt).localeCompare(a.repliedAt ?? a.updatedAt)
  );

  return {
    columns: { drafted, sent, replied },
    counts: {
      drafted: drafted.length,
      sent: sent.length,
      replied: replied.length,
      total: drafted.length + sent.length + replied.length,
    },
  };
}

/** Loads drafts, outreach events, sent Gmail records, and open events to build the board state. */
export async function loadUserBoardState(
  userId: string,
  store: OverlapStore
): Promise<BoardState> {
  const [drafts, events, people, sentEmails, emailOpens, tasks] =
    await Promise.all([
      store.listDrafts(userId),
      store.listOutreachEvents(userId),
      store.listPeople(),
      store.listSentEmails(userId),
      store.listEmailOpens(userId),
      store.listTasks(userId),
    ]);
  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  return buildBoardState({
    drafts,
    events,
    peopleMap,
    sentEmails,
    emailOpens,
    tasks,
  });
}

/**
 * Marks a user's draft as user-reported Sent and logs a `sent` OutreachEvent.
 * Note: `now` parameter is for internal/test clock injection only (not public API).
 */
export async function markDraftSent({
  store,
  userId,
  draftId,
  note = "",
  providerMessageId,
  origin,
  fetchFn,
  now,
}: {
  store: OverlapStore;
  userId: string;
  draftId: string;
  note?: string;
  providerMessageId?: string | null;
  origin?: string | null;
  fetchFn?: FetchLike;
  now?: Date | string | number;
}): Promise<{ draft: Draft; event: OutreachEvent } | null> {
  const existing = await store.getDraft(userId, draftId);
  if (!existing) return null;

  const iso = toIso(now);
  const updated: Draft = {
    ...existing,
    status: "sent",
    sentAt: iso,
    repliedAt: null,
    providerMessageId:
      providerMessageId !== undefined
        ? providerMessageId
        : existing.providerMessageId,
    updatedAt: iso,
  };
  await store.saveDraft(userId, updated);

  const event: OutreachEvent = {
    id: randomUUID(),
    userId,
    draftId: updated.id,
    personId: updated.personId,
    companyId: updated.companyId,
    status: "sent",
    note: note.trim(),
    occurredAt: iso,
  };
  await store.saveOutreachEvent(userId, event);

  await ensureFollowUpTasksForSentDraft({
    store,
    userId,
    draft: updated,
    sentAtIso: iso,
    origin,
    fetchFn,
  });

  return { draft: updated, event };
}

/**
 * Marks a user's draft as Replied and logs a `replied` OutreachEvent.
 */
export async function markDraftReplied({
  store,
  userId,
  draftId,
  note = "",
  fetchFn,
  now,
}: {
  store: OverlapStore;
  userId: string;
  draftId: string;
  note?: string;
  fetchFn?: FetchLike;
  now?: Date | string | number;
}): Promise<{ draft: Draft; event: OutreachEvent } | null> {
  const existing = await store.getDraft(userId, draftId);
  if (!existing) return null;

  const iso = toIso(now);
  const updated: Draft = {
    ...existing,
    status: "replied",
    sentAt: existing.sentAt ?? iso,
    repliedAt: iso,
    updatedAt: iso,
  };
  await store.saveDraft(userId, updated);

  const event: OutreachEvent = {
    id: randomUUID(),
    userId,
    draftId: updated.id,
    personId: updated.personId,
    companyId: updated.companyId,
    status: "replied",
    note: note.trim(),
    occurredAt: iso,
  };
  await store.saveOutreachEvent(userId, event);

  await cancelOpenFollowUpTasksForDraft({
    store,
    userId,
    draftId: updated.id,
    fetchFn,
  });

  return { draft: updated, event };
}

/**
 * Moves a draft back to Drafted status and logs a `drafted` OutreachEvent.
 */
export async function moveDraftBackToDrafted({
  store,
  userId,
  draftId,
  note = "",
  fetchFn,
  now,
}: {
  store: OverlapStore;
  userId: string;
  draftId: string;
  note?: string;
  fetchFn?: FetchLike;
  now?: Date | string | number;
}): Promise<{ draft: Draft; event: OutreachEvent } | null> {
  const existing = await store.getDraft(userId, draftId);
  if (!existing) return null;

  const iso = toIso(now);
  const updated: Draft = {
    ...existing,
    status: "draft",
    sentAt: null,
    repliedAt: null,
    updatedAt: iso,
  };
  await store.saveDraft(userId, updated);

  const event: OutreachEvent = {
    id: randomUUID(),
    userId,
    draftId: updated.id,
    personId: updated.personId,
    companyId: updated.companyId,
    status: "drafted",
    note: note.trim(),
    occurredAt: iso,
  };
  await store.saveOutreachEvent(userId, event);

  await cancelOpenFollowUpTasksForDraft({
    store,
    userId,
    draftId: updated.id,
    fetchFn,
  });

  return { draft: updated, event };
}

/**
 * Appends a `note` OutreachEvent on a draft without changing its column.
 */
export async function addDraftNote({
  store,
  userId,
  draftId,
  note,
  now,
}: {
  store: OverlapStore;
  userId: string;
  draftId: string;
  note: string;
  now?: Date | string | number;
}): Promise<OutreachEvent | null> {
  const existing = await store.getDraft(userId, draftId);
  if (!existing) return null;

  const iso = toIso(now);
  const event: OutreachEvent = {
    id: randomUUID(),
    userId,
    draftId: existing.id,
    personId: existing.personId,
    companyId: existing.companyId,
    status: "note",
    note: note.trim(),
    occurredAt: iso,
  };
  await store.saveOutreachEvent(userId, event);
  return event;
}

/**
 * Records a `meeting_booked` OutreachEvent on a replied draft without altering
 * its column or DB schema (idempotent after the latest reply).
 */
export async function markDraftMeetingBooked({
  store,
  userId,
  draftId,
  note = "",
  now,
}: {
  store: OverlapStore;
  userId: string;
  draftId: string;
  note?: string;
  now?: Date | string | number;
}): Promise<{ draft: Draft; event: OutreachEvent } | null> {
  const existing = await store.getDraft(userId, draftId);
  if (!existing) return null;

  const events = await store.listOutreachEvents(userId);
  const existingMeeting = events
    .filter((e) => e.draftId === existing.id && e.status === "meeting_booked")
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
    .pop();

  if (
    existingMeeting &&
    (!existing.repliedAt || existingMeeting.occurredAt >= existing.repliedAt)
  ) {
    return { draft: existing, event: existingMeeting };
  }

  const iso = toIso(now);
  const event: OutreachEvent = {
    id: randomUUID(),
    userId,
    draftId: existing.id,
    personId: existing.personId,
    companyId: existing.companyId,
    status: "meeting_booked",
    note: note.trim() || "Meeting booked",
    occurredAt: iso,
  };
  await store.saveOutreachEvent(userId, event);

  const updated: Draft = {
    ...existing,
    updatedAt: iso,
  };
  await store.saveDraft(userId, updated);
  return { draft: updated, event };
}

/**
 * Generates and saves a follow-up draft (Day 3 or Day 7) linked to `draftId`
 * and logs a `followup_drafted` OutreachEvent on the parent draft.
 */
export async function createFollowUpDraft({
  store,
  userId,
  draftId,
  day,
  sessionUserName,
  now,
  signal,
}: {
  store: OverlapStore;
  userId: string;
  draftId: string;
  day?: FollowUpDay;
  sessionUserName?: string | null;
  now?: Date | string | number;
  signal?: AbortSignal;
}): Promise<{
  followUpDraft: Draft;
  event: OutreachEvent;
  day: FollowUpDay;
  factCheck: FactCheckResult;
} | null> {
  const parentDraft = await store.getDraft(userId, draftId);
  if (!parentDraft) return null;

  if (parentDraft.status === "replied" || Boolean(parentDraft.repliedAt)) {
    throw new FollowUpError(
      "ALREADY_REPLIED",
      409,
      "Cannot write a follow-up after a reply has been recorded."
    );
  }

  if (parentDraft.status !== "sent") {
    throw new FollowUpError(
      "NOT_SENT",
      409,
      "Send the first email before writing a follow-up."
    );
  }

  const sentRecord = await store.getSentEmailByDraftId(userId, parentDraft.id);
  if (
    sentRecord?.repliedAt &&
    (!parentDraft.sentAt || sentRecord.repliedAt >= parentDraft.sentAt)
  ) {
    throw new FollowUpError(
      "ALREADY_REPLIED",
      409,
      "Cannot write a follow-up after a reply has been recorded."
    );
  }

  const personRecord = await store.getPerson(parentDraft.personId);
  if (!personRecord) return null;

  const [profile, allFacts, allDrafts, allEvents] = await Promise.all([
    store.getProfile(userId),
    store.listFacts(userId),
    store.listDrafts(userId),
    store.listOutreachEvents(userId),
  ]);

  const childFollowUps = allDrafts.filter(
    (d) => d.followUpOfDraftId === parentDraft.id
  );
  const followUpEvents = allEvents.filter(
    (e) => e.draftId === parentDraft.id && e.status === "followup_drafted"
  );
  const resolvedDay: FollowUpDay =
    day ?? (Math.max(childFollowUps.length, followUpEvents.length) >= 1 ? 7 : 3);

  const generated = await generateFollowUpWithAi({
    day: resolvedDay,
    originalSubject: parentDraft.subject,
    originalBody: parentDraft.body,
    profile,
    sessionUserName,
    facts: allFacts,
    person: personRecord.person,
    company: personRecord.company,
    signal,
  });

  const iso = toIso(now);
  const followUpDraft: Draft = {
    id: randomUUID(),
    userId,
    personId: personRecord.person.id,
    companyId: personRecord.company.id,
    toEmail: parentDraft.toEmail ?? personRecord.person.email ?? null,
    subject: generated.subject,
    body: generated.body,
    status: "draft",
    tone: parentDraft.tone ?? "short",
    engine: generated.engine,
    seed: 0,
    generatedSubject: generated.subject,
    generatedBody: generated.body,
    generatedSentences: generated.sentences,
    followUpOfDraftId: parentDraft.id,
    createdAt: iso,
    updatedAt: iso,
  };

  await store.saveDraft(userId, followUpDraft);

  const event: OutreachEvent = {
    id: randomUUID(),
    userId,
    draftId: parentDraft.id,
    personId: parentDraft.personId,
    companyId: parentDraft.companyId,
    status: "followup_drafted",
    note: `Day ${resolvedDay} follow-up draft created (${followUpDraft.subject})`,
    occurredAt: iso,
  };
  await store.saveOutreachEvent(userId, event);

  return {
    followUpDraft,
    event,
    day: resolvedDay,
    factCheck: generated.factCheck,
  };
}
