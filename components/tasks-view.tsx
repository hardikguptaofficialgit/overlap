"use client";

import {
  ArrowSquareOut,
  ArrowsClockwise,
  CalendarBlank,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle,
  Clock,
  LinkBreak,
  PencilSimple,
  PlugsConnected,
  Plus,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import type { CalendarEventRecord } from "@/lib/integrations/calendar";
import type { EnrichedTask } from "@/lib/tasks/tasks";
import type { TaskKind } from "@/lib/types";

interface TasksViewProps {
  initialTasks: EnrichedTask[];
  initialEvents: CalendarEventRecord[];
  initialCalendarConnected: boolean;
  initialCalendarRevoked: boolean;
  initialEventsError: string | null;
  googleConfigured: boolean;
  todayKolkataKey: string;
  defaultCustomDueDate: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function toKolkataDateKey(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const ist = new Date(ms + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDueDisplay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatEventTime(iso: string): string {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return iso;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function kindLabel(kind: TaskKind): string {
  if (kind === "followup_day3") return "Day 3 follow-up";
  if (kind === "followup_day7") return "Day 7 follow-up";
  return "Custom";
}

function kindChipClass(kind: TaskKind): string {
  if (kind === "followup_day3") return "clay-chip-butter";
  if (kind === "followup_day7") return "clay-chip-lilac";
  return "clay-pill text-[var(--text-secondary)]";
}

export function TasksView({
  initialTasks,
  initialEvents,
  initialCalendarConnected,
  initialCalendarRevoked,
  initialEventsError,
  googleConfigured,
  todayKolkataKey,
  defaultCustomDueDate,
}: TasksViewProps) {
  const [tasks, setTasks] = useState<EnrichedTask[]>(initialTasks);
  const [events, setEvents] = useState<CalendarEventRecord[]>(initialEvents);
  const [calendarConnected, setCalendarConnected] = useState(
    initialCalendarConnected
  );
  const [calendarRevoked, setCalendarRevoked] = useState(
    initialCalendarRevoked
  );
  const [eventsError, setEventsError] = useState<string | null>(
    initialEventsError
  );
  const [loadingEvents, setLoadingEvents] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [newDueDate, setNewDueDate] = useState(defaultCustomDueDate);
  const [newNotes, setNewNotes] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);

  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [editingDueTaskId, setEditingDueTaskId] = useState<string | null>(null);
  const [editingDueValue, setEditingDueValue] = useState<string>("");

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refreshCalendarEvents() {
    if (loadingEvents) return;
    setLoadingEvents(true);
    setEventsError(null);
    try {
      const res = await fetch("/api/calendar/events");
      const data = (await res.json()) as {
        events?: CalendarEventRecord[];
        connected?: boolean;
        error?: { code?: string; message?: string };
      };
      if (!res.ok) {
        if (data.error?.code === "reconnect_required") {
          setCalendarConnected(false);
          setCalendarRevoked(true);
        } else if (data.error?.code === "CALENDAR_NOT_CONNECTED") {
          setCalendarConnected(false);
        }
        setEventsError(
          data.error?.message ?? "Could not load Google Calendar events."
        );
        return;
      }
      setCalendarConnected(true);
      setCalendarRevoked(false);
      setEvents(data.events ?? []);
    } catch {
      setEventsError("Could not reach Google Calendar right now.");
    } finally {
      setLoadingEvents(false);
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (creatingTask || !newTitle.trim() || !newDueDate.trim()) return;
    setCreatingTask(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          dueAt: newDueDate.trim(),
          notes: newNotes.trim(),
          kind: "custom",
        }),
      });
      const data = (await res.json()) as {
        task?: EnrichedTask;
        error?: { message?: string };
      };
      if (!res.ok || !data.task) {
        setError(data.error?.message ?? "Could not create task.");
        return;
      }
      setTasks((prev) =>
        [...prev, data.task!].sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      );
      setNewTitle("");
      setNewNotes("");
      setNotice("Task added.");
    } catch {
      setError("Could not create task right now.");
    } finally {
      setCreatingTask(false);
    }
  }

  async function handleToggleDone(task: EnrichedTask) {
    if (busyTaskId) return;
    setBusyTaskId(task.id);
    setError(null);
    setNotice(null);
    const nextStatus = task.status === "done" ? "open" : "done";

    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json()) as {
        task?: EnrichedTask;
        error?: { message?: string };
      };
      if (!res.ok || !data.task) {
        setError(data.error?.message ?? "Could not update task.");
        return;
      }
      setTasks((prev) =>
        prev.map((item) => (item.id === task.id ? data.task! : item))
      );
      if (nextStatus === "done" && task.calendarEventId) {
        setEvents((prev) =>
          prev.filter((evt) => evt.id !== task.calendarEventId)
        );
      }
      setNotice(nextStatus === "done" ? "Marked done." : "Reopened task.");
    } catch {
      setError("Could not update task right now.");
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleSaveDueDate(taskId: string) {
    if (busyTaskId || !editingDueValue.trim()) return;
    setBusyTaskId(taskId);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dueAt: editingDueValue.trim() }),
      });
      const data = (await res.json()) as {
        task?: EnrichedTask;
        error?: { message?: string };
      };
      if (!res.ok || !data.task) {
        setError(data.error?.message ?? "Could not update due date.");
        return;
      }
      setTasks((prev) =>
        prev
          .map((item) => (item.id === taskId ? data.task! : item))
          .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      );
      setEditingDueTaskId(null);
      setNotice("Due date updated.");
      if (data.task.calendarEventId && calendarConnected) {
        void refreshCalendarEvents();
      }
    } catch {
      setError("Could not update due date right now.");
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleAddOrUpdateCalendar(task: EnrichedTask) {
    if (busyTaskId) return;
    setBusyTaskId(task.id);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/calendar`,
        { method: "POST" }
      );
      const data = (await res.json()) as {
        task?: EnrichedTask;
        event?: CalendarEventRecord;
        action?: "created" | "updated";
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !data.task) {
        if (data.error?.code === "reconnect_required") {
          setCalendarConnected(false);
          setCalendarRevoked(true);
        } else if (data.error?.code === "CALENDAR_NOT_CONNECTED") {
          setCalendarConnected(false);
        }
        setError(
          data.error?.message ?? "Could not add this task to Google Calendar."
        );
        return;
      }

      setTasks((prev) =>
        prev.map((item) => (item.id === task.id ? data.task! : item))
      );
      if (data.event) {
        setEvents((prev) => {
          const rest = prev.filter((evt) => evt.id !== data.event!.id);
          return [...rest, data.event!].sort((a, b) =>
            a.start.localeCompare(b.start)
          );
        });
      }
      setCalendarConnected(true);
      setCalendarRevoked(false);
      setNotice(
        data.action === "updated"
          ? "Updated event in Google Calendar."
          : "Added reminder to Google Calendar."
      );
    } catch {
      setError("Could not add this task to Google Calendar right now.");
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleRemoveFromCalendar(task: EnrichedTask) {
    if (busyTaskId) return;
    setBusyTaskId(task.id);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/calendar`,
        { method: "DELETE" }
      );
      const data = (await res.json()) as {
        task?: EnrichedTask;
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !data.task) {
        if (data.error?.code === "reconnect_required") {
          setCalendarConnected(false);
          setCalendarRevoked(true);
        }
        setError(
          data.error?.message ?? "Could not remove event from Google Calendar."
        );
        return;
      }

      const removedEventId = task.calendarEventId;
      setTasks((prev) =>
        prev.map((item) => (item.id === task.id ? data.task! : item))
      );
      if (removedEventId) {
        setEvents((prev) => prev.filter((evt) => evt.id !== removedEventId));
      }
      setNotice("Removed from Google Calendar.");
    } catch {
      setError("Could not remove event from Google Calendar right now.");
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleDeleteTask(task: EnrichedTask) {
    if (busyTaskId) return;
    setBusyTaskId(task.id);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        setError(data.error?.message ?? "Could not delete task.");
        return;
      }
      setTasks((prev) => prev.filter((item) => item.id !== task.id));
      if (task.calendarEventId) {
        setEvents((prev) =>
          prev.filter((evt) => evt.id !== task.calendarEventId)
        );
      }
      setNotice("Task deleted.");
    } catch {
      setError("Could not delete task right now.");
    } finally {
      setBusyTaskId(null);
    }
  }

  const overdueTasks: EnrichedTask[] = [];
  const todayTasks: EnrichedTask[] = [];
  const upcomingTasks: EnrichedTask[] = [];
  const doneTasks: EnrichedTask[] = [];

  for (const task of tasks) {
    if (task.status === "done") {
      doneTasks.push(task);
      continue;
    }
    const taskDayKey = toKolkataDateKey(task.dueAt);
    if (!taskDayKey || taskDayKey < todayKolkataKey) {
      overdueTasks.push(task);
    } else if (taskDayKey === todayKolkataKey) {
      todayTasks.push(task);
    } else {
      upcomingTasks.push(task);
    }
  }

  const sections: Array<{
    id: string;
    title: string;
    chipClass: string;
    emptyText: string;
    items: EnrichedTask[];
  }> = [
    {
      id: "overdue",
      title: "Overdue",
      chipClass: "clay-chip-peach",
      emptyText: "Nothing overdue.",
      items: overdueTasks,
    },
    {
      id: "today",
      title: "Today",
      chipClass: "clay-chip-butter",
      emptyText: "Nothing due today.",
      items: todayTasks,
    },
    {
      id: "upcoming",
      title: "Upcoming",
      chipClass: "clay-chip-sky",
      emptyText: "No upcoming follow-ups scheduled yet.",
      items: upcomingTasks,
    },
    {
      id: "done",
      title: "Done",
      chipClass: "clay-chip-sage",
      emptyText: "Completed tasks show up here.",
      items: doneTasks,
    },
  ];

  const eventLinkById = new Map(
    events.map((evt) => [evt.id, evt.htmlLink]).filter((pair): pair is [string, string] => Boolean(pair[1]))
  );

  return (
    <div className="space-y-6">
      {/* Quick add custom task */}
      <section className="clay-card p-5 sm:p-6">
        <form
          onSubmit={(e) => void handleCreateTask(e)}
          className="flex flex-col gap-3 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add a custom follow-up or outreach task..."
            aria-label="New task title"
            className="clay-inset clay-focus min-h-11 min-w-0 flex-1 px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:min-h-10 sm:text-sm"
          />
          <input
            type="date"
            value={newDueDate}
            onChange={(e) => setNewDueDate(e.target.value)}
            aria-label="New task due date"
            className="clay-inset clay-focus min-h-11 px-3.5 py-2.5 text-base font-medium text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
          />
          <input
            type="text"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Optional note"
            aria-label="Optional task note"
            className="clay-inset clay-focus min-h-11 min-w-0 px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:min-h-10 sm:w-44 sm:text-xs"
          />
          <button
            type="submit"
            disabled={creatingTask || !newTitle.trim() || !newDueDate.trim()}
            className="clay-btn-primary clay-focus inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            <span>{creatingTask ? "Adding..." : "Add task"}</span>
          </button>
        </form>
      </section>

      {error ? (
        <div
          role="alert"
          className="clay-chip-peach flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-medium"
        >
          <span className="inline-flex items-center gap-2">
            <WarningCircle size={16} weight="bold" aria-hidden="true" />
            <span>{error}</span>
          </span>
          {!calendarConnected ? (
            <Link
              href="/settings"
              className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center px-3 py-1.5 text-[11px] font-semibold sm:min-h-8 sm:py-1"
            >
              Open Settings
            </Link>
          ) : null}
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className="clay-chip-sage flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-medium"
        >
          <CheckCircle size={16} weight="bold" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
        {/* Left: Task sections */}
        <div className="space-y-5">
          {tasks.length === 0 ? (
            <section className="clay-card space-y-4 p-8 text-center">
              <span className="clay-chip-lilac mx-auto inline-flex h-11 w-11 items-center justify-center">
                <CalendarCheck size={22} weight="duotone" aria-hidden="true" />
              </span>
              <div className="space-y-1.5">
                <h2 className="text-xl font-semibold tracking-tight">
                  No follow-up tasks yet
                </h2>
                <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
                  When a draft moves to Sent, Overlap creates Day-3 and Day-7
                  follow-up tasks automatically and cancels them if the founder
                  replies.
                </p>
              </div>
              <div className="pt-1">
                <Link
                  href="/track"
                  className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-xs font-semibold"
                >
                  <span>Open Board</span>
                </Link>
              </div>
            </section>
          ) : (
            sections.map((section) => (
              <section key={section.id} className="clay-card space-y-3 p-5">
                <header className="flex items-center justify-between gap-2 border-b border-[var(--border-clay)] pb-3">
                  <span
                    className={`${section.chipClass} px-3 py-1 text-xs font-semibold`}
                  >
                    {section.title}
                  </span>
                  <span className="clay-inset px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-secondary)]">
                    {section.items.length}
                  </span>
                </header>

                {section.items.length === 0 ? (
                  <p className="clay-inset px-4 py-3 text-xs text-[var(--text-muted)]">
                    {section.emptyText}
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {section.items.map((task) => {
                      const isBusy = busyTaskId === task.id;
                      const isEditingDue = editingDueTaskId === task.id;
                      const calHref =
                        (task.calendarEventId &&
                          eventLinkById.get(task.calendarEventId)) ||
                        "https://calendar.google.com/calendar/r";

                      return (
                        <li
                          key={task.id}
                          className="clay-card-soft space-y-2.5 p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-3">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={task.status === "done"}
                                aria-label={
                                  task.status === "done"
                                    ? `Reopen ${task.title}`
                                    : `Mark ${task.title} done`
                                }
                                disabled={isBusy}
                                onClick={() => void handleToggleDone(task)}
                                className="clay-focus -m-2 inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <span
                                  className={`inline-flex h-5 w-5 items-center justify-center rounded-md border border-[var(--border-clay)] ${
                                    task.status === "done"
                                      ? "clay-chip-sage"
                                      : "clay-inset"
                                  }`}
                                >
                                  {task.status === "done" ? (
                                    <Check
                                      size={12}
                                      weight="bold"
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                </span>
                              </button>

                              <div className="min-w-0 space-y-1">
                                <p
                                  className={`text-sm font-semibold ${
                                    task.status === "done"
                                      ? "line-through text-[var(--text-muted)]"
                                      : "text-[var(--text-primary)]"
                                  }`}
                                >
                                  {task.title}
                                </p>

                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span
                                    className={`${kindChipClass(task.kind)} px-2.5 py-0.5 font-semibold`}
                                  >
                                    {kindLabel(task.kind)}
                                  </span>

                                  <span className="clay-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[var(--text-secondary)]">
                                    <Clock size={11} aria-hidden="true" />
                                    <span>{formatDueDisplay(task.dueAt)}</span>
                                  </span>

                                  {task.personName ? (
                                    <span className="text-[var(--text-secondary)]">
                                      {task.personName}
                                      {task.companyName
                                        ? ` · ${task.companyName}`
                                        : ""}
                                    </span>
                                  ) : null}

                                  {task.draftId ? (
                                    <Link
                                      href={`/emails/${task.draftId}`}
                                      className="clay-focus inline-flex min-h-10 items-center font-medium text-[var(--text-secondary)] underline-offset-2 hover:underline sm:min-h-0"
                                    >
                                      View draft
                                    </Link>
                                  ) : null}
                                </div>

                                {task.notes ? (
                                  <p className="text-xs text-[var(--text-muted)]">
                                    {task.notes}
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteTask(task)}
                              aria-label={`Delete ${task.title}`}
                              className="clay-btn-secondary clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Trash
                                size={14}
                                weight="bold"
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          {/* Edit due date + Calendar controls */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-clay)] pt-2.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              {isEditingDue ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="date"
                                    value={editingDueValue}
                                    onChange={(e) =>
                                      setEditingDueValue(e.target.value)
                                    }
                                    aria-label={`Edit due date for ${task.title}`}
                                    className="clay-inset clay-focus min-h-10 px-2.5 py-1.5 text-base text-[var(--text-primary)] sm:py-1 sm:text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={isBusy || !editingDueValue}
                                    onClick={() =>
                                      void handleSaveDueDate(task.id)
                                    }
                                    className="clay-btn-primary clay-focus min-h-10 cursor-pointer px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50 sm:min-h-8 sm:py-1"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setEditingDueTaskId(null)}
                                    className="clay-btn-secondary clay-focus min-h-10 cursor-pointer px-3 py-1.5 text-[11px] font-semibold sm:min-h-8 sm:py-1"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setEditingDueTaskId(task.id);
                                    setEditingDueValue(
                                      toKolkataDateKey(task.dueAt) ||
                                        defaultCustomDueDate
                                    );
                                  }}
                                  className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50 sm:min-h-8 sm:py-1"
                                >
                                  <PencilSimple
                                    size={12}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Edit due</span>
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {task.calendarEventId ? (
                                <>
                                  <a
                                    href={calHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="clay-chip-sage clay-focus inline-flex min-h-10 items-center gap-1 px-3 py-1.5 text-[11px] font-semibold hover:underline sm:min-h-8 sm:px-2.5 sm:py-1"
                                  >
                                    <CalendarCheck
                                      size={12}
                                      weight="bold"
                                      aria-hidden="true"
                                    />
                                    <span>In Calendar</span>
                                    <ArrowSquareOut
                                      size={11}
                                      weight="bold"
                                      aria-hidden="true"
                                    />
                                  </a>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleRemoveFromCalendar(task)
                                    }
                                    className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50 sm:min-h-8 sm:px-2.5 sm:py-1"
                                  >
                                    <LinkBreak
                                      size={12}
                                      weight="bold"
                                      aria-hidden="true"
                                    />
                                    <span>Remove</span>
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleAddOrUpdateCalendar(task)
                                  }
                                  className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50 sm:min-h-8 sm:py-1"
                                >
                                  <CalendarPlus
                                    size={12}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Add to Calendar</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ))
          )}
        </div>

        {/* Right: Your calendar, next 14 days */}
        <aside className="clay-card space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CalendarBlank
                  size={18}
                  weight="duotone"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold tracking-tight">
                  Your calendar, next 14 days
                </h2>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Primary Google Calendar in Asia/Kolkata.
              </p>
            </div>

            {calendarConnected ? (
              <button
                type="button"
                disabled={loadingEvents}
                onClick={() => void refreshCalendarEvents()}
                aria-label="Refresh upcoming calendar events"
                className="clay-btn-secondary clay-focus inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50 sm:min-h-8 sm:px-2.5"
              >
                <ArrowsClockwise
                  size={12}
                  weight="bold"
                  aria-hidden="true"
                  className={loadingEvents ? "animate-spin" : ""}
                />
                <span>{loadingEvents ? "Loading..." : "Refresh"}</span>
              </button>
            ) : null}
          </div>

          {!calendarConnected ? (
            <div className="clay-inset space-y-3 p-4">
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {calendarRevoked
                  ? "Your Google Calendar permission expired or was revoked. Reconnect to add follow-up events and view upcoming schedule."
                  : "Connect Google Calendar to place 15-minute follow-up reminders at 10:00 IST and see upcoming events here."}
              </p>
              {eventsError ? (
                <p className="clay-chip-peach rounded-xl px-3 py-2 text-[11px] font-medium">
                  {eventsError}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {googleConfigured ? (
                  <a
                    href="/api/integrations/google/connect?feature=calendar"
                    className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
                  >
                    <PlugsConnected
                      size={14}
                      weight="bold"
                      aria-hidden="true"
                    />
                    <span>
                      {calendarRevoked
                        ? "Reconnect Calendar"
                        : "Connect Google Calendar"}
                    </span>
                  </a>
                ) : (
                  <Link
                    href="/settings"
                    className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
                  >
                    <span>Open Settings</span>
                  </Link>
                )}
              </div>
            </div>
          ) : eventsError ? (
            <div className="clay-chip-peach space-y-2 rounded-2xl p-4 text-xs">
              <p className="font-medium">{eventsError}</p>
              <button
                type="button"
                onClick={() => void refreshCalendarEvents()}
                className="clay-btn-secondary clay-focus min-h-10 cursor-pointer px-3 py-1.5 text-[11px] font-semibold sm:min-h-8 sm:py-1"
              >
                Try again
              </button>
            </div>
          ) : loadingEvents && events.length === 0 ? (
            <p className="clay-inset px-4 py-6 text-center text-xs text-[var(--text-muted)]">
              Loading upcoming calendar events...
            </p>
          ) : events.length === 0 ? (
            <p className="clay-inset px-4 py-6 text-center text-xs text-[var(--text-muted)]">
              No events in the next 14 days.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {events.map((evt) => (
                <li key={evt.id} className="clay-card-soft space-y-1.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {evt.summary}
                    </p>
                    {evt.htmlLink ? (
                      <a
                        href={evt.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${evt.summary} in Google Calendar`}
                        className="clay-focus inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:h-6 sm:w-6"
                      >
                        <ArrowSquareOut
                          size={13}
                          weight="bold"
                          aria-hidden="true"
                        />
                      </a>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {formatEventTime(evt.start)}
                  </p>
                  {evt.overlapTaskId ? (
                    <span className="clay-chip-sage inline-flex px-2 py-0.5 text-[10px] font-semibold">
                      Overlap follow-up
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
