import {
  type CalendarEventRecord,
  getKolkataDateKey,
} from "@/lib/integrations/calendar";
import type { EnrichedPendingSend } from "@/lib/mcp/agent-requests";
import {
  type BoardCard,
  type BoardState,
  computeFollowUpStatus,
  type FollowUpSchedule,
} from "@/lib/outreach/board";
import type { EnrichedTask } from "@/lib/tasks/tasks";
import type { OutreachEvent } from "@/lib/types";

export type FollowUpUrgency = "overdue" | "due_today";

export interface FollowUpBucketItem {
  card: BoardCard;
  followUp: FollowUpSchedule;
  urgency: FollowUpUrgency;
}

export interface ReplyBucketItem {
  card: BoardCard;
  repliedAt: string | null;
}

export interface TaskBucketItem {
  task: EnrichedTask;
  isOverdue: boolean;
}

export interface TodayBuckets {
  todayKolkataKey: string;
  followUps: FollowUpBucketItem[];
  replies: ReplyBucketItem[];
  approvals: EnrichedPendingSend[];
  tasks: TaskBucketItem[];
  calendarEvents: CalendarEventRecord[];
  counts: {
    followUps: number;
    replies: number;
    approvals: number;
    tasks: number;
    calendarEvents: number;
    tasksAndEvents: number;
    totalActionItems: number;
  };
}

function toMs(value: Date | string | number | undefined): number {
  if (value === undefined) return Date.now();
  if (typeof value === "number") return value;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isNaN(ms) ? Date.now() : ms;
}

function resolveFollowUpCount(
  card: BoardCard,
  eventsByDraft: Map<string, OutreachEvent[]>
): number {
  const eventCount = (eventsByDraft.get(card.draftId) ?? []).filter(
    (e) => e.status === "followup_drafted"
  ).length;
  const boardHint = card.followUp?.completed
    ? 2
    : card.followUp?.step === 7
      ? 1
      : 0;
  return Math.max(card.followUpDraftIds.length, eventCount, boardHint);
}

function hasLaterUserActionAfterReply({
  card,
  eventsByDraft,
  tasks,
}: {
  card: BoardCard;
  eventsByDraft: Map<string, OutreachEvent[]>;
  tasks: ReadonlyArray<EnrichedTask>;
}): boolean {
  if (card.meetingBookedAt) {
    return true;
  }

  const repliedAtMs = card.repliedAt ? Date.parse(card.repliedAt) : Number.NaN;
  const hasValidReplyTime = !Number.isNaN(repliedAtMs);

  const draftEvents = eventsByDraft.get(card.draftId) ?? [];
  for (const ev of draftEvents) {
    if (ev.status === "replied") continue;
    if (ev.status === "meeting_booked") {
      if (!hasValidReplyTime || Date.parse(ev.occurredAt) >= repliedAtMs) {
        return true;
      }
      continue;
    }
    if (!hasValidReplyTime) continue;
    const evMs = Date.parse(ev.occurredAt);
    if (!Number.isNaN(evMs) && evMs > repliedAtMs) {
      return true;
    }
  }

  if (hasValidReplyTime) {
    for (const task of tasks) {
      const matchesDraft = task.draftId === card.draftId;
      const matchesCustomPerson =
        task.kind === "custom" && task.personId === card.personId;
      if (!matchesDraft && !matchesCustomPerson) continue;
      const createdMs = Date.parse(task.createdAt);
      if (!Number.isNaN(createdMs) && createdMs > repliedAtMs) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Pure bucketing and sorting function for the `/today` action queue.
 * Groups overdue/due-today follow-ups, unhandled founder replies,
 * pending MCP approvals, open tasks due today/earlier, and today's Calendar events.
 */
export function buildTodayBuckets({
  board,
  events,
  tasks,
  pendingSends,
  calendarEvents = [],
  now,
}: {
  board: BoardState;
  events: ReadonlyArray<OutreachEvent>;
  tasks: ReadonlyArray<EnrichedTask>;
  pendingSends: ReadonlyArray<EnrichedPendingSend>;
  calendarEvents?: ReadonlyArray<CalendarEventRecord>;
  now?: Date | string | number;
}): TodayBuckets {
  const nowMs = toMs(now);
  const todayKolkataKey = getKolkataDateKey(nowMs);

  const eventsByDraft = new Map<string, OutreachEvent[]>();
  for (const ev of events) {
    if (!ev.draftId) continue;
    const list = eventsByDraft.get(ev.draftId) ?? [];
    list.push(ev);
    eventsByDraft.set(ev.draftId, list);
  }

  // 1. Follow-ups overdue + due today
  const followUps: FollowUpBucketItem[] = [];
  for (const card of board.columns.sent) {
    const followUpCount = resolveFollowUpCount(card, eventsByDraft);
    const followUp = computeFollowUpStatus({
      sentAt: card.sentAt,
      now: nowMs,
      followUpCount,
    });
    if (!followUp || followUp.completed) continue;

    const dueDateKey = getKolkataDateKey(followUp.nextDueAt);
    if (!followUp.isDue && dueDateKey > todayKolkataKey) continue;

    const urgency: FollowUpUrgency =
      dueDateKey < todayKolkataKey || followUp.overdueDays >= 1
        ? "overdue"
        : "due_today";

    followUps.push({ card, followUp, urgency });
  }

  followUps.sort((a, b) => {
    const aRank = a.urgency === "overdue" ? 0 : 1;
    const bRank = b.urgency === "overdue" ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;

    const dueCmp = a.followUp.nextDueAt.localeCompare(b.followUp.nextDueAt);
    if (dueCmp !== 0) return dueCmp;

    return a.card.personName.localeCompare(b.card.personName);
  });

  // 2. Founder replies needing response (replied cards with no later user action)
  const replies: ReplyBucketItem[] = [];
  for (const card of board.columns.replied) {
    if (hasLaterUserActionAfterReply({ card, eventsByDraft, tasks })) {
      continue;
    }
    replies.push({ card, repliedAt: card.repliedAt });
  }

  replies.sort((a, b) => {
    if (a.repliedAt && b.repliedAt) {
      const cmp = a.repliedAt.localeCompare(b.repliedAt);
      if (cmp !== 0) return cmp;
    } else if (a.repliedAt && !b.repliedAt) {
      return -1;
    } else if (!a.repliedAt && b.repliedAt) {
      return 1;
    }
    return a.card.personName.localeCompare(b.card.personName);
  });

  // 3. Pending MCP agent send approvals (oldest waiting first)
  const approvals = pendingSends
    .filter((item) => item.status === "pending")
    .sort((a, b) => {
      const cmp = a.createdAt.localeCompare(b.createdAt);
      if (cmp !== 0) return cmp;
      return a.id.localeCompare(b.id);
    });

  // 4. Open tasks due today or overdue
  const todayTasks: TaskBucketItem[] = [];
  for (const task of tasks) {
    if (task.status !== "open") continue;
    const dueKey = getKolkataDateKey(task.dueAt);
    if (dueKey > todayKolkataKey) continue;
    todayTasks.push({
      task,
      isOverdue: dueKey < todayKolkataKey,
    });
  }

  todayTasks.sort((a, b) => {
    const aRank = a.isOverdue ? 0 : 1;
    const bRank = b.isOverdue ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;

    const dueCmp = a.task.dueAt.localeCompare(b.task.dueAt);
    if (dueCmp !== 0) return dueCmp;

    return a.task.title.localeCompare(b.task.title);
  });

  // 5. Today's calendar events (Asia/Kolkata day)
  const todayCalendarEvents = calendarEvents
    .filter((ev) => ev.start && getKolkataDateKey(ev.start) === todayKolkataKey)
    .sort((a, b) => a.start.localeCompare(b.start));

  const tasksAndEvents = todayTasks.length + todayCalendarEvents.length;

  return {
    todayKolkataKey,
    followUps,
    replies,
    approvals,
    tasks: todayTasks,
    calendarEvents: todayCalendarEvents,
    counts: {
      followUps: followUps.length,
      replies: replies.length,
      approvals: approvals.length,
      tasks: todayTasks.length,
      calendarEvents: todayCalendarEvents.length,
      tasksAndEvents,
      totalActionItems:
        followUps.length +
        replies.length +
        approvals.length +
        tasksAndEvents,
    },
  };
}
