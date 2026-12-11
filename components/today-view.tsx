"use client";

import {
  ArrowRight,
  ArrowSquareOut,
  CalendarBlank,
  CalendarCheck,
  ChartBar,
  Check,
  CheckCircle,
  Clock,
  Copy,
  EnvelopeSimple,
  PaperPlaneTilt,
  PlugsConnected,
  Robot,
  Sparkle,
  SunHorizon,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { EngineBadge } from "@/components/ui/engine-badge";
import type { AiEngine } from "@/lib/ai/provider";
import type { OutreachFunnelAnalytics } from "@/lib/analytics/funnel";
import type { FactCheckResult } from "@/lib/draft/factcheck";
import type { CalendarEventRecord } from "@/lib/integrations/calendar";
import type { EnrichedPendingSend } from "@/lib/mcp/agent-requests";
import type { BoardState } from "@/lib/outreach/board";
import type {
  FollowUpBucketItem,
  ReplyBucketItem,
  TaskBucketItem,
  TodayBuckets,
} from "@/lib/today/buckets";

interface TodayViewProps {
  initialBuckets: TodayBuckets;
  initialAnalytics: OutreachFunnelAnalytics;
  calendarConnected: boolean;
  calendarRevoked: boolean;
  calendarError: string | null;
  googleConfigured: boolean;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatEventTime(iso: string): string {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return "All day";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatDueTime(iso: string): string {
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

function stageBarColorClass(index: number): string {
  const classes = [
    "bg-[var(--pastel-lilac-bg)]",
    "bg-[var(--pastel-sky-bg)]",
    "bg-[var(--pastel-butter-bg)]",
    "bg-[var(--pastel-peach-bg)]",
    "bg-[var(--pastel-sage-bg)]",
    "bg-[var(--pastel-sage-bg)]",
  ];
  return classes[index] ?? "bg-[var(--pastel-sage-bg)]";
}

/**
 * Interactive "Needs action today" hub + outreach analytics funnel for `/today`.
 */
export function TodayView({
  initialBuckets,
  initialAnalytics,
  calendarConnected,
  calendarRevoked,
  calendarError,
  googleConfigured,
}: TodayViewProps) {
  const [followUps, setFollowUps] = useState<FollowUpBucketItem[]>(
    initialBuckets.followUps
  );
  const [replies, setReplies] = useState<ReplyBucketItem[]>(
    initialBuckets.replies
  );
  const [approvals, setApprovals] = useState<EnrichedPendingSend[]>(
    initialBuckets.approvals
  );
  const [tasks, setTasks] = useState<TaskBucketItem[]>(initialBuckets.tasks);
  const [calendarEvents] = useState<CalendarEventRecord[]>(
    initialBuckets.calendarEvents
  );
  const [analytics, setAnalytics] =
    useState<OutreachFunnelAnalytics>(initialAnalytics);

  const [busyFollowUpId, setBusyFollowUpId] = useState<string | null>(null);
  const [busyReplyActionId, setBusyReplyActionId] = useState<string | null>(
    null
  );
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const [openReplyHelperId, setOpenReplyHelperId] = useState<string | null>(
    null
  );
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});
  const [replySuggestions, setReplySuggestions] = useState<
    Record<
      string,
      {
        subject: string;
        body: string;
        engine: AiEngine;
        factCheck: FactCheckResult;
      }
    >
  >({});
  const [replySuggestBusyId, setReplySuggestBusyId] = useState<string | null>(
    null
  );
  const [copiedReplyId, setCopiedReplyId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{
    text: string;
    href?: string;
    linkLabel?: string;
  } | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const tasksAndEventsCount = tasks.length + calendarEvents.length;
  const maxFunnelCount = Math.max(
    1,
    ...analytics.stages.map((stage) => stage.count)
  );

  async function handleWriteFollowUp(item: FollowUpBucketItem) {
    if (busyFollowUpId) return;
    setBusyFollowUpId(item.card.draftId);
    setErrorToast(null);
    setNotice(null);

    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(item.card.draftId)}/follow-up`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ day: item.followUp.step }),
        }
      );
      const json = (await res.json()) as {
        followUpDraft?: { id: string };
        day?: 3 | 7;
        board?: BoardState;
        error?: { message?: string };
      };
      if (!res.ok || !json.followUpDraft) {
        setErrorToast(
          json.error?.message ?? "Could not create follow-up draft."
        );
        return;
      }

      setFollowUps((prev) =>
        prev.filter((entry) => entry.card.draftId !== item.card.draftId)
      );
      setNotice({
        text: `Day ${json.day ?? item.followUp.step} follow-up draft created for ${item.card.personName}.`,
        href: `/emails/${json.followUpDraft.id}`,
        linkLabel: "Open follow-up draft",
      });
    } catch {
      setErrorToast("Could not create follow-up draft.");
    } finally {
      setBusyFollowUpId(null);
    }
  }

  async function handleSuggestReply(item: ReplyBucketItem) {
    const replyText = (replyTexts[item.card.draftId] ?? "").trim();
    if (!replyText || replySuggestBusyId) return;
    setReplySuggestBusyId(item.card.draftId);
    setErrorToast(null);

    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(item.card.draftId)}/reply-suggest`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ replyText }),
        }
      );
      const json = (await res.json()) as {
        subject?: string;
        body?: string;
        engine?: AiEngine;
        factCheck?: FactCheckResult;
        error?: { message?: string };
      };
      if (!res.ok || !json.body || !json.factCheck) {
        setErrorToast(
          json.error?.message ?? "Could not suggest a response right now."
        );
        return;
      }

      setReplySuggestions((prev) => ({
        ...prev,
        [item.card.draftId]: {
          subject: json.subject ?? `Re: ${item.card.subject}`,
          body: json.body!,
          engine: json.engine ?? "rules",
          factCheck: json.factCheck!,
        },
      }));
    } catch {
      setErrorToast("Could not suggest a response right now.");
    } finally {
      setReplySuggestBusyId(null);
    }
  }

  async function handleCopySuggestion(
    draftId: string,
    suggestion: { subject: string; body: string }
  ) {
    try {
      await navigator.clipboard.writeText(
        `Subject: ${suggestion.subject}\n\n${suggestion.body}`
      );
      setCopiedReplyId(draftId);
      setTimeout(() => {
        setCopiedReplyId((prev) => (prev === draftId ? null : prev));
      }, 2000);
    } catch {
      setErrorToast("Clipboard permission denied. Copy the suggestion manually.");
    }
  }

  async function handleMarkMeetingBooked(item: ReplyBucketItem) {
    if (busyReplyActionId) return;
    const previousReplies = replies;
    const previousAnalytics = analytics;

    setBusyReplyActionId(item.card.draftId);
    setErrorToast(null);
    setNotice(null);

    // Optimistic update: remove from needing-response queue & bump Meeting funnel count
    setReplies((prev) =>
      prev.filter((entry) => entry.card.draftId !== item.card.draftId)
    );
    setAnalytics((prev) => {
      const nextStages = prev.stages.map((stage, idx) => {
        if (stage.id !== "meeting") return stage;
        const count = stage.count + 1;
        const prevCount = prev.stages[idx - 1]?.count ?? 0;
        return {
          ...stage,
          count,
          conversionFromPrev:
            prevCount > 0 ? Math.round((count / prevCount) * 100) : null,
        };
      });
      return { ...prev, stages: nextStages };
    });

    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(item.card.draftId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "meeting_booked",
            note: "Meeting booked",
          }),
        }
      );
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setReplies(previousReplies);
        setAnalytics(previousAnalytics);
        setErrorToast(
          json.error?.message ?? "Could not record meeting booked."
        );
        return;
      }

      if (openReplyHelperId === item.card.draftId) {
        setOpenReplyHelperId(null);
      }
      setNotice({
        text: `Marked meeting booked with ${item.card.personName}.`,
        href: `/track#card-${item.card.draftId}`,
        linkLabel: "View on Board",
      });
    } catch {
      setReplies(previousReplies);
      setAnalytics(previousAnalytics);
      setErrorToast("Could not record meeting booked.");
    } finally {
      setBusyReplyActionId(null);
    }
  }

  async function handleApprovalDecision(
    req: EnrichedPendingSend,
    decision: "approve" | "reject"
  ) {
    if (busyApprovalId) return;
    const previousApprovals = approvals;
    const previousAnalytics = analytics;

    setBusyApprovalId(req.id);
    setErrorToast(null);
    setNotice(null);

    // Optimistically remove from pending queue
    setApprovals((prev) => prev.filter((item) => item.id !== req.id));
    if (decision === "approve") {
      setAnalytics((prev) => {
        const sentToday = prev.sendCap.sentToday + 1;
        const remainingToday = Math.max(0, prev.sendCap.dailyCap - sentToday);
        const percentUsed =
          prev.sendCap.dailyCap > 0
            ? Math.min(100, Math.round((sentToday / prev.sendCap.dailyCap) * 100))
            : 0;
        return {
          ...prev,
          sendCap: {
            ...prev.sendCap,
            sentToday,
            remainingToday,
            percentUsed,
          },
        };
      });
    }

    try {
      const res = await fetch(
        `/api/agent-requests/${encodeURIComponent(req.id)}/${decision}`,
        { method: "POST" }
      );
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setApprovals(previousApprovals);
        setAnalytics(previousAnalytics);
        setErrorToast(
          json.error?.message ??
            (decision === "approve"
              ? "Could not approve and send agent request."
              : "Could not reject agent request.")
        );
        return;
      }

      setNotice({
        text:
          decision === "approve"
            ? `Approved and sent email to ${req.to}.`
            : `Rejected agent send request to ${req.to}.`,
      });
    } catch {
      setApprovals(previousApprovals);
      setAnalytics(previousAnalytics);
      setErrorToast(
        decision === "approve"
          ? "Could not approve agent request right now."
          : "Could not reject agent request right now."
      );
    } finally {
      setBusyApprovalId(null);
    }
  }

  async function handleCompleteTask(item: TaskBucketItem) {
    if (busyTaskId) return;
    const previousTasks = tasks;
    setBusyTaskId(item.task.id);
    setErrorToast(null);
    setNotice(null);

    // Optimistically remove completed task
    setTasks((prev) => prev.filter((entry) => entry.task.id !== item.task.id));

    try {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(item.task.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "done" }),
        }
      );
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setTasks(previousTasks);
        setErrorToast(json.error?.message ?? "Could not complete task.");
        return;
      }
      setNotice({
        text: `Completed task: ${item.task.title}`,
      });
    } catch {
      setTasks(previousTasks);
      setErrorToast("Could not complete task right now.");
    } finally {
      setBusyTaskId(null);
    }
  }

  const summaryChips: Array<{
    href: string;
    label: string;
    count: number;
    chipClass: string;
  }> = [
    {
      href: "#follow-ups",
      label: "Follow-ups due",
      count: followUps.length,
      chipClass: followUps.length > 0 ? "clay-chip-peach" : "clay-pill",
    },
    {
      href: "#replies",
      label: "Replies waiting",
      count: replies.length,
      chipClass: replies.length > 0 ? "clay-chip-sage" : "clay-pill",
    },
    {
      href: "#approvals",
      label: "Agent approvals",
      count: approvals.length,
      chipClass: approvals.length > 0 ? "clay-chip-butter" : "clay-pill",
    },
    {
      href: "#tasks-events",
      label: "Tasks & events",
      count: tasksAndEventsCount,
      chipClass: tasksAndEventsCount > 0 ? "clay-chip-sky" : "clay-pill",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top summary chips */}
      <div
        aria-label="Today summary counts"
        className="flex flex-wrap items-center gap-2"
      >
        {summaryChips.map((chip) => (
          <a
            key={chip.href}
            href={chip.href}
            className={`${chip.chipClass} clay-focus inline-flex min-h-10 items-center gap-2 px-3.5 py-2 text-xs font-semibold`}
          >
            <span>{chip.label}</span>
            <span className="rounded-full bg-black/10 px-2 py-0.5 font-mono text-[11px] dark:bg-white/15">
              {chip.count}
            </span>
          </a>
        ))}
      </div>

      {/* Inline error toast & success notice */}
      {errorToast ? (
        <div
          role="alert"
          className="clay-chip-peach flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium"
        >
          <div className="flex min-w-0 items-center gap-2">
            <WarningCircle size={18} weight="bold" className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{errorToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorToast(null)}
            aria-label="Dismiss error"
            className="clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full"
          >
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="clay-chip-sage flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium"
        >
          <div className="flex min-w-0 items-center gap-2">
            <CheckCircle size={18} weight="bold" className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{notice.text}</span>
          </div>
          <div className="flex items-center gap-2">
            {notice.href ? (
              <Link
                href={notice.href}
                className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold"
              >
                <span>{notice.linkLabel ?? "Open"}</span>
                <ArrowRight size={13} weight="bold" aria-hidden="true" />
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full"
            >
              <X size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* 4 Needs-action-today sections */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* 2a. Follow-ups overdue + due today */}
        <section id="follow-ups" className="clay-card min-w-0 space-y-4 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="clay-chip-peach inline-flex h-9 w-9 shrink-0 items-center justify-center">
                <Clock size={18} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold tracking-tight">
                  Follow-ups due
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Overdue and due today
                </p>
              </div>
            </div>
            <span className="clay-pill px-2.5 py-0.5 font-mono text-xs font-semibold">
              {followUps.length}
            </span>
          </div>

          {followUps.length === 0 ? (
            <div className="clay-inset space-y-3 p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                No follow-ups overdue or due today.
              </p>
              <Link
                href="/track"
                className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
              >
                <span>Open Board</span>
                <ArrowRight size={13} weight="bold" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {followUps.map((item) => {
                const isBusy = busyFollowUpId === item.card.draftId;
                return (
                  <li
                    key={item.card.draftId}
                    className="clay-card-soft min-w-0 space-y-3 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {item.card.personName}
                        </p>
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          {item.card.companyName}
                          {item.card.personRole ? ` · ${item.card.personRole}` : ""}
                        </p>
                      </div>
                      <span
                        className={`${
                          item.urgency === "overdue"
                            ? "clay-chip-peach"
                            : "clay-chip-butter"
                        } shrink-0 px-2.5 py-0.5 text-[11px] font-semibold`}
                      >
                        {item.urgency === "overdue"
                          ? item.followUp.overdueDays > 0
                            ? `Overdue ${item.followUp.overdueDays}d`
                            : "Overdue"
                          : "Due today"}{" "}
                        · Day {item.followUp.step}
                      </span>
                    </div>

                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {item.card.subject}
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(busyFollowUpId)}
                        onClick={() => void handleWriteFollowUp(item)}
                        className="clay-btn-primary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Sparkle size={13} weight="bold" aria-hidden="true" />
                        <span>
                          {isBusy
                            ? "Drafting..."
                            : `Write Day ${item.followUp.step} follow-up`}
                        </span>
                      </button>

                      <Link
                        href={`/emails/${item.card.draftId}`}
                        className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                      >
                        <EnvelopeSimple size={13} weight="bold" aria-hidden="true" />
                        <span>Open draft</span>
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 2b. Founder replies needing response */}
        <section id="replies" className="clay-card min-w-0 space-y-4 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="clay-chip-sage inline-flex h-9 w-9 shrink-0 items-center justify-center">
                <CheckCircle size={18} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold tracking-tight">
                  Founder replies needing response
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Replies with no later action yet
                </p>
              </div>
            </div>
            <span className="clay-pill px-2.5 py-0.5 font-mono text-xs font-semibold">
              {replies.length}
            </span>
          </div>

          {replies.length === 0 ? (
            <div className="clay-inset space-y-3 p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                No founder replies waiting on a response.
              </p>
              <Link
                href="/track"
                className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
              >
                <span>View Board</span>
                <ArrowRight size={13} weight="bold" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {replies.map((item) => {
                const isOpen = openReplyHelperId === item.card.draftId;
                const isBusyAction = busyReplyActionId === item.card.draftId;
                const isSuggestBusy = replySuggestBusyId === item.card.draftId;
                const suggestion = replySuggestions[item.card.draftId];
                const replyInput = replyTexts[item.card.draftId] ?? "";

                return (
                  <li
                    key={item.card.draftId}
                    className="clay-card-soft min-w-0 space-y-3 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {item.card.personName}
                        </p>
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          {item.card.companyName}
                          {item.card.personRole ? ` · ${item.card.personRole}` : ""}
                        </p>
                      </div>
                      {item.repliedAt ? (
                        <span className="clay-chip-sage shrink-0 px-2.5 py-0.5 text-[11px] font-semibold">
                          Replied {formatShortDate(item.repliedAt)}
                        </span>
                      ) : null}
                    </div>

                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {item.card.subject}
                    </p>

                    {item.card.latestNote ? (
                      <p className="clay-inset px-3 py-2 text-xs text-[var(--text-secondary)]">
                        {item.card.latestNote}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setOpenReplyHelperId((prev) =>
                            prev === item.card.draftId ? null : item.card.draftId
                          )
                        }
                        className="clay-btn-primary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                      >
                        <Sparkle size={13} weight="bold" aria-hidden="true" />
                        <span>{isOpen ? "Hide reply helper" : "Reply helper"}</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(busyReplyActionId)}
                        onClick={() => void handleMarkMeetingBooked(item)}
                        className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <CalendarCheck size={13} weight="bold" aria-hidden="true" />
                        <span>
                          {isBusyAction ? "Saving..." : "Meeting booked"}
                        </span>
                      </button>

                      <Link
                        href={`/track#card-${item.card.draftId}`}
                        className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                      >
                        <span>Board</span>
                        <ArrowRight size={13} weight="bold" aria-hidden="true" />
                      </Link>
                    </div>

                    {isOpen ? (
                      <div className="clay-inset space-y-2.5 p-3">
                        <label
                          htmlFor={`today-reply-${item.card.draftId}`}
                          className="block text-xs font-semibold text-[var(--text-secondary)]"
                        >
                          Paste founder reply
                        </label>
                        <textarea
                          id={`today-reply-${item.card.draftId}`}
                          rows={3}
                          value={replyInput}
                          disabled={isSuggestBusy}
                          onChange={(e) =>
                            setReplyTexts((prev) => ({
                              ...prev,
                              [item.card.draftId]: e.target.value,
                            }))
                          }
                          placeholder="Paste what the founder wrote to generate a grounded response..."
                          className="clay-card-soft clay-focus w-full resize-y px-3 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-xs"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isSuggestBusy || !replyInput.trim()}
                            onClick={() => void handleSuggestReply(item)}
                            className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Sparkle size={12} weight="bold" aria-hidden="true" />
                            <span>
                              {isSuggestBusy ? "Drafting..." : "Suggest response"}
                            </span>
                          </button>
                          <Link
                            href={`/emails/${item.card.draftId}`}
                            className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                          >
                            <span>Open original draft</span>
                          </Link>
                        </div>

                        {suggestion ? (
                          <div className="clay-card-soft space-y-2 p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                Suggested response
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <EngineBadge
                                  engine={suggestion.engine}
                                  compact
                                  title="Reply engine"
                                />
                                <span
                                  className={`${
                                    suggestion.factCheck.allBacked
                                      ? "clay-chip-sage"
                                      : "clay-chip-peach"
                                  } px-2 py-0.5 text-[10px] font-semibold`}
                                >
                                  {suggestion.factCheck.pillLabel}
                                </span>
                              </div>
                            </div>
                            <p className="font-medium text-[var(--text-secondary)]">
                              Subject: {suggestion.subject}
                            </p>
                            <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]">
                              {suggestion.body}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopySuggestion(
                                  item.card.draftId,
                                  suggestion
                                )
                              }
                              className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold"
                            >
                              {copiedReplyId === item.card.draftId ? (
                                <Check size={12} weight="bold" aria-hidden="true" />
                              ) : (
                                <Copy size={12} weight="bold" aria-hidden="true" />
                              )}
                              <span>
                                {copiedReplyId === item.card.draftId
                                  ? "Copied"
                                  : "Copy response"}
                              </span>
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 2c. Pending MCP agent send approvals */}
        <section id="approvals" className="clay-card min-w-0 space-y-4 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="clay-chip-butter inline-flex h-9 w-9 shrink-0 items-center justify-center">
                <Robot size={18} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold tracking-tight">
                  Agent send approvals
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  MCP ask-mode requests awaiting confirmation
                </p>
              </div>
            </div>
            <span className="clay-pill px-2.5 py-0.5 font-mono text-xs font-semibold">
              {approvals.length}
            </span>
          </div>

          {approvals.length === 0 ? (
            <div className="clay-inset space-y-3 p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                No pending agent send requests.
              </p>
              <Link
                href="/settings#agent-requests"
                className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
              >
                <span>Agent settings</span>
                <ArrowRight size={13} weight="bold" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {approvals.map((req) => {
                const isBusy = busyApprovalId === req.id;
                return (
                  <li
                    key={req.id}
                    className="clay-card-soft min-w-0 space-y-3 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {req.personName
                            ? req.companyName
                              ? `${req.personName} (${req.companyName})`
                              : req.personName
                            : req.to}
                        </p>
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          To: {req.to}
                        </p>
                      </div>
                      <span className="clay-chip-butter shrink-0 px-2.5 py-0.5 text-[11px] font-semibold">
                        Pending
                      </span>
                    </div>

                    <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {req.subject}
                    </p>

                    {req.body ? (
                      <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {req.body}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(busyApprovalId)}
                        onClick={() => void handleApprovalDecision(req, "approve")}
                        className="clay-btn-primary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <PaperPlaneTilt size={13} weight="bold" aria-hidden="true" />
                        <span>{isBusy ? "Sending..." : "Approve & send"}</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(busyApprovalId)}
                        onClick={() => void handleApprovalDecision(req, "reject")}
                        className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <X size={13} weight="bold" aria-hidden="true" />
                        <span>Reject</span>
                      </button>

                      <Link
                        href={`/emails/${req.draftId}`}
                        className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                      >
                        <span>Review draft</span>
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 2d. Today's tasks & calendar events */}
        <section id="tasks-events" className="clay-card min-w-0 space-y-4 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="clay-chip-sky inline-flex h-9 w-9 shrink-0 items-center justify-center">
                <CalendarBlank size={18} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold tracking-tight">
                  Today&apos;s tasks &amp; events
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Open tasks due today and Calendar schedule
                </p>
              </div>
            </div>
            <span className="clay-pill px-2.5 py-0.5 font-mono text-xs font-semibold">
              {tasksAndEventsCount}
            </span>
          </div>

          {!calendarConnected ? (
            <div className="clay-inset flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
              <span className="min-w-0 text-[var(--text-secondary)]">
                {calendarRevoked
                  ? "Google Calendar permission expired. Reconnect to view today's events."
                  : "Google Calendar not connected. Connect to see today's events here."}
              </span>
              {googleConfigured ? (
                <a
                  href="/api/integrations/google/connect?feature=calendar"
                  className="clay-btn-secondary clay-focus inline-flex min-h-10 shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <PlugsConnected size={13} weight="bold" aria-hidden="true" />
                  <span>{calendarRevoked ? "Reconnect" : "Connect Calendar"}</span>
                </a>
              ) : (
                <Link
                  href="/settings"
                  className="clay-btn-secondary clay-focus inline-flex min-h-10 shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <span>Settings</span>
                </Link>
              )}
            </div>
          ) : calendarError ? (
            <p className="clay-chip-peach rounded-2xl px-3.5 py-2.5 text-xs font-medium">
              {calendarError}
            </p>
          ) : null}

          {tasks.length === 0 && calendarEvents.length === 0 ? (
            <div className="clay-inset space-y-3 p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                No open tasks or events scheduled for today.
              </p>
              <Link
                href="/tasks"
                className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
              >
                <span>Open Tasks</span>
                <ArrowRight size={13} weight="bold" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {tasks.length > 0 ? (
                <ul className="space-y-2.5">
                  {tasks.map((item) => {
                    const isBusy = busyTaskId === item.task.id;
                    return (
                      <li
                        key={item.task.id}
                        className="clay-card-soft flex flex-wrap items-center justify-between gap-3 p-3.5"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`${
                                item.isOverdue
                                  ? "clay-chip-peach"
                                  : "clay-chip-butter"
                              } px-2 py-0.5 text-[10px] font-semibold`}
                            >
                              {item.isOverdue ? "Overdue" : "Today"}
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {formatDueTime(item.task.dueAt)}
                            </span>
                          </div>
                          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {item.task.title}
                          </p>
                          {item.task.notes ? (
                            <p className="truncate text-xs text-[var(--text-secondary)]">
                              {item.task.notes}
                            </p>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(busyTaskId)}
                          onClick={() => void handleCompleteTask(item)}
                          className="clay-btn-secondary clay-focus inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Check size={13} weight="bold" aria-hidden="true" />
                          <span>{isBusy ? "Saving..." : "Mark done"}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}

              {calendarEvents.length > 0 ? (
                <ul className="space-y-2.5">
                  {calendarEvents.map((evt) => (
                    <li
                      key={evt.id}
                      className="clay-card-soft flex items-center justify-between gap-3 p-3.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="clay-chip-sky px-2 py-0.5 text-[10px] font-semibold">
                            Calendar
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            {formatEventTime(evt.start)}
                          </span>
                        </div>
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {evt.summary}
                        </p>
                      </div>
                      {evt.htmlLink ? (
                        <a
                          href={evt.htmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${evt.summary} in Google Calendar`}
                          className="clay-btn-secondary clay-focus inline-flex h-10 w-10 shrink-0 items-center justify-center"
                        >
                          <ArrowSquareOut size={15} weight="bold" aria-hidden="true" />
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="pt-1">
                <Link
                  href="/tasks"
                  className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                >
                  <span>All tasks &amp; calendar</span>
                  <ArrowRight size={13} weight="bold" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 3. Outreach Analytics Funnel */}
      <section id="analytics" className="clay-card space-y-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="clay-chip-lilac inline-flex h-9 w-9 shrink-0 items-center justify-center">
              <ChartBar size={18} weight="duotone" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-semibold tracking-tight">
                Outreach analytics
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Your funnel conversion, daily Gmail send cap, and reply rates
              </p>
            </div>
          </div>

          <span className="clay-pill inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">
            <SunHorizon size={14} weight="duotone" aria-hidden="true" />
            <span>
              {analytics.totalSent} sent · {analytics.totalReplied} replied
            </span>
          </span>
        </div>

        {/* Funnel: Matched -> Drafted -> Sent -> Opened -> Replied -> Meeting */}
        <div className="clay-card-soft space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-tight">
              Conversion funnel
            </h3>
            <span className="text-xs text-[var(--text-muted)]">
              Count &amp; step-to-step conversion
            </span>
          </div>

          <div className="space-y-3">
            {analytics.stages.map((stage, idx) => {
              const barWidth =
                stage.count > 0
                  ? Math.max(8, Math.round((stage.count / maxFunnelCount) * 100))
                  : 0;
              return (
                <div key={stage.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {stage.label}
                    </span>
                    <div className="flex items-center gap-2">
                      {stage.conversionFromPrev !== null ? (
                        <span className="clay-pill px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                          {stage.conversionFromPrev}% from prev
                        </span>
                      ) : null}
                      <span className="min-w-[2.25rem] text-right font-mono font-semibold text-[var(--text-primary)]">
                        {stage.count}
                      </span>
                    </div>
                  </div>
                  <div
                    aria-hidden="true"
                    className="clay-inset h-3 w-full overflow-hidden p-0.5"
                  >
                    {barWidth > 0 ? (
                      <div
                        className={`${stageBarColorClass(idx)} h-full rounded-full transition-all duration-300`}
                        style={{ width: `${barWidth}%` }}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Daily Gmail send cap meter + Best tone & sector */}
        <div className="grid gap-4 md:grid-cols-3">
          {/* Daily Gmail send cap */}
          <div className="clay-card-soft flex flex-col justify-between space-y-3 p-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold tracking-tight">
                  Daily Gmail cap
                </h3>
                <span className="clay-chip-sky px-2.5 py-0.5 font-mono text-[11px] font-semibold">
                  {analytics.sendCap.sentToday} / {analytics.sendCap.dailyCap}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {analytics.sendCap.remainingToday} sends remaining today
              </p>
            </div>

            <div className="space-y-2">
              <div
                role="progressbar"
                aria-label="Daily Gmail send cap usage"
                aria-valuenow={analytics.sendCap.sentToday}
                aria-valuemin={0}
                aria-valuemax={analytics.sendCap.dailyCap}
                className="clay-inset h-3.5 w-full overflow-hidden p-0.5"
              >
                {analytics.sendCap.percentUsed > 0 ? (
                  <div
                    className={`${
                      analytics.sendCap.percentUsed >= 90
                        ? "bg-[var(--pastel-peach-bg)]"
                        : "bg-[var(--pastel-sage-bg)]"
                    } h-full rounded-full`}
                    style={{
                      width: `${Math.max(6, analytics.sendCap.percentUsed)}%`,
                    }}
                  />
                ) : null}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Resets after midnight IST ({analytics.sendCap.percentUsed}% used)
              </p>
            </div>
          </div>

          {/* Best tone by reply rate */}
          <div className="clay-card-soft space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-tight">
                Best tone
              </h3>
              {analytics.bestTone ? (
                <span className="clay-chip-sage px-2.5 py-0.5 text-[11px] font-semibold">
                  {analytics.bestTone.label} · {analytics.bestTone.replyRate}%
                </span>
              ) : null}
            </div>

            {!analytics.bestTone ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Send your first email to compare reply rates across Short, Warm,
                and Bold tones.
              </p>
            ) : (
              <div className="space-y-2.5">
                {analytics.bestTone.lowSample ? (
                  <p className="clay-chip-butter inline-block px-2.5 py-1 text-[11px] font-medium">
                    Low sample (&lt;3 sends) — send more to confirm
                  </p>
                ) : null}
                <ul className="space-y-2">
                  {analytics.toneStats.map((item) => (
                    <li key={item.key} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--text-primary)]">
                          {item.label}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {item.repliedCount}/{item.sentCount} ({item.replyRate}%)
                        </span>
                      </div>
                      <div
                        aria-hidden="true"
                        className="clay-inset h-2 w-full overflow-hidden p-0.5"
                      >
                        {item.replyRate > 0 ? (
                          <div
                            className="h-full rounded-full bg-[var(--pastel-sage-bg)]"
                            style={{ width: `${Math.max(8, item.replyRate)}%` }}
                          />
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Best sector by reply rate */}
          <div className="clay-card-soft space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-tight">
                Best sector
              </h3>
              {analytics.bestSector ? (
                <span className="clay-chip-lilac max-w-full truncate px-2.5 py-0.5 text-[11px] font-semibold">
                  {analytics.bestSector.label} · {analytics.bestSector.replyRate}%
                </span>
              ) : null}
            </div>

            {!analytics.bestSector ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Send your first email to see which startup sector replies most.
              </p>
            ) : (
              <div className="space-y-2.5">
                {analytics.bestSector.lowSample ? (
                  <p className="clay-chip-butter inline-block px-2.5 py-1 text-[11px] font-medium">
                    Low sample (&lt;3 sends) — send more to confirm
                  </p>
                ) : null}
                <ul className="space-y-2">
                  {analytics.sectorStats.slice(0, 4).map((item) => (
                    <li key={item.key} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">
                          {item.label}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                          {item.repliedCount}/{item.sentCount} ({item.replyRate}%)
                        </span>
                      </div>
                      <div
                        aria-hidden="true"
                        className="clay-inset h-2 w-full overflow-hidden p-0.5"
                      >
                        {item.replyRate > 0 ? (
                          <div
                            className="h-full rounded-full bg-[var(--pastel-lilac-bg)]"
                            style={{ width: `${Math.max(8, item.replyRate)}%` }}
                          />
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
