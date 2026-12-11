"use client";

import {
  ArrowLeft,
  ArrowRight,
  ArrowsClockwise,
  ArrowUUpLeft,
  CalendarBlank,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle,
  CheckSquareOffset,
  Clock,
  Copy,
  DownloadSimple,
  EnvelopeSimple,
  Eye,
  Intersect,
  NotePencil,
  PaperPlaneTilt,
  Prohibit,
  Robot,
  Sparkle,
  WarningCircle,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EngineBadge } from "@/components/ui/engine-badge";
import type { AiEngine } from "@/lib/ai/provider";
import type { FactCheckResult } from "@/lib/draft/factcheck";
import { isRecipientBlockedByDnc } from "@/lib/email/dnc";
import type { BoardCard, BoardColumnId, BoardState } from "@/lib/outreach/board";
import type { DoNotContactEntry } from "@/lib/types";

interface TrackBoardProps {
  initialBoard: BoardState;
  gmailConnected?: boolean;
  gmailRevoked?: boolean;
  initialLastSyncedAt?: string | null;
  dncEntries?: DoNotContactEntry[];
  openTrackingEnabled?: boolean;
  pendingSendsCount?: number;
}

const COLUMNS: Array<{
  id: BoardColumnId;
  title: string;
  emptyHint: string;
  chipClass: string;
}> = [
  {
    id: "drafted",
    title: "Drafted",
    emptyHint: "No drafts waiting here.",
    chipClass: "clay-chip-lilac",
  },
  {
    id: "sent",
    title: "Sent",
    emptyHint: "Mark a drafted email as sent after you send it.",
    chipClass: "clay-chip-sky",
  },
  {
    id: "replied",
    title: "Replied",
    emptyHint: "Mark replies as founders write back.",
    chipClass: "clay-chip-sage",
  },
];

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function followUpChipClass(card: BoardCard): string {
  if (!card.followUp) return "clay-pill";
  if (card.followUp.isDue) return "clay-chip-peach";
  if (card.followUp.completed) return "clay-chip-sage";
  return "clay-chip-butter";
}

/**
 * Interactive 3-column Clay Kanban outreach board (Drafted, Sent, Replied)
 * with keyboard-accessible move buttons, drag-and-drop, and Day-3/7 follow-ups.
 */
export function TrackBoard({
  initialBoard,
  gmailConnected = false,
  gmailRevoked = false,
  initialLastSyncedAt = null,
  dncEntries = [],
  openTrackingEnabled = false,
  pendingSendsCount = 0,
}: TrackBoardProps) {
  const [board, setBoard] = useState<BoardState>(initialBoard);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    initialLastSyncedAt
  );
  const [syncing, setSyncing] = useState(false);
  const autoSyncedRef = useRef(false);
  const [notesByDraft, setNotesByDraft] = useState<Record<string, string>>({});
  const [replyTextsByDraft, setReplyTextsByDraft] = useState<
    Record<string, string>
  >({});
  const [replySuggestionsByDraft, setReplySuggestionsByDraft] = useState<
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
  const [replyBusyDraftId, setReplyBusyDraftId] = useState<string | null>(null);
  const [copiedReplyDraftId, setCopiedReplyDraftId] = useState<string | null>(
    null
  );
  const [busyDraftId, setBusyDraftId] = useState<string | null>(null);
  const [calendarBusyTaskId, setCalendarBusyTaskId] = useState<string | null>(
    null
  );
  const [draggedCard, setDraggedCard] = useState<{
    draftId: string;
    from: BoardColumnId;
  } | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<BoardColumnId | null>(
    null
  );
  const [notice, setNotice] = useState<{
    text: string;
    href?: string;
    linkLabel?: string;
    engine?: AiEngine;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runReplySync(isAuto: boolean) {
    if (syncing) return;
    setSyncing(true);
    if (!isAuto) {
      setError(null);
      setNotice(null);
    }
    try {
      const res = await fetch("/api/track/sync", { method: "POST" });
      if (res.status === 429) {
        if (!isAuto) {
          const data = (await res.json()) as { error?: { message?: string } };
          setNotice({
            text:
              data.error?.message ??
              "Synced recently. Wait a moment before syncing again.",
          });
        }
        return;
      }
      const data = (await res.json()) as {
        synced?: boolean;
        repliesFound?: number;
        checked?: number;
        lastReplySyncAt?: string | null;
        board?: BoardState;
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !data.board) {
        if (!isAuto) {
          setError(data.error?.message ?? "Could not sync Gmail replies.");
        }
        return;
      }
      setBoard(data.board);
      if (data.lastReplySyncAt) {
        setLastSyncedAt(data.lastReplySyncAt);
      }
      if (!isAuto || (data.repliesFound ?? 0) > 0) {
        const found = data.repliesFound ?? 0;
        const checked = data.checked ?? 0;
        setNotice({
          text:
            found > 0
              ? `Detected ${found} new ${found === 1 ? "reply" : "replies"} from Gmail.`
              : `Synced ${checked} sent ${checked === 1 ? "thread" : "threads"} — no new replies yet.`,
        });
      }
    } catch {
      if (!isAuto) {
        setError("Could not sync Gmail replies right now.");
      }
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    if (autoSyncedRef.current || !gmailConnected) return;
    autoSyncedRef.current = true;
    void runReplySync(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gmailConnected]);

  if (board.counts.total === 0) {
    return (
      <section className="clay-card space-y-4 p-8 text-center sm:p-10">
        <span className="clay-chip-lilac mx-auto inline-flex h-11 w-11 items-center justify-center">
          <CheckSquareOffset size={22} weight="duotone" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">
            Nothing drafted yet. Pick someone from Matches.
          </h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Create a cold email draft from your ranked matches, then move it
            across Drafted, Sent, and Replied here.
          </p>
        </div>
        <div className="pt-2">
          <Link
            href="/matches"
            className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-2 px-6 py-3 text-sm font-semibold"
          >
            <Intersect size={16} weight="bold" aria-hidden="true" />
            <span>Pick someone from Matches</span>
          </Link>
        </div>
      </section>
    );
  }

  // Enforce strictly one primary action on screen: move button of the first actionable card
  const primaryDraftId =
    board.columns.drafted[0]?.draftId ??
    board.columns.sent[0]?.draftId ??
    null;

  async function runCardAction(
    draftId: string,
    action:
      | "mark_sent"
      | "mark_replied"
      | "back_to_drafted"
      | "meeting_booked"
      | "add_note",
    overrideNote?: string
  ) {
    if (busyDraftId) return;
    setBusyDraftId(draftId);
    setError(null);
    setNotice(null);

    const noteValue = (overrideNote ?? notesByDraft[draftId] ?? "").trim();

    try {
      const res = await fetch(`/api/track/${encodeURIComponent(draftId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          note: noteValue,
        }),
      });
      const json = (await res.json()) as {
        board?: BoardState;
        error?: { message?: string };
      };
      if (!res.ok || !json.board) {
        setError(json.error?.message ?? "Could not update outreach card.");
        return;
      }

      setBoard(json.board);
      if (noteValue) {
        setNotesByDraft((prev) => ({ ...prev, [draftId]: "" }));
      }
      const message =
        action === "mark_sent"
          ? "Marked as sent (user-reported)."
          : action === "mark_replied"
            ? "Marked as replied."
            : action === "back_to_drafted"
              ? "Moved back to Drafted."
              : action === "meeting_booked"
                ? "Marked as meeting booked."
                : "Note saved.";
      setNotice({ text: message });
    } catch {
      setError("Could not update outreach card.");
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handleDraftFollowUp(card: BoardCard) {
    if (busyDraftId) return;
    setBusyDraftId(card.draftId);
    setError(null);
    setNotice(null);

    const day = card.followUp?.step ?? 3;

    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(card.draftId)}/follow-up`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ day }),
        }
      );
      const json = (await res.json()) as {
        followUpDraft?: { id: string };
        board?: BoardState;
        day?: 3 | 7;
        engine?: AiEngine;
        error?: { message?: string };
      };
      if (!res.ok || !json.board || !json.followUpDraft) {
        setError(json.error?.message ?? "Could not create follow-up draft.");
        return;
      }

      setBoard(json.board);
      setNotice({
        text: `Day ${json.day ?? day} follow-up draft created for ${card.personName} and added to Drafted.`,
        href: `/emails/${json.followUpDraft.id}`,
        linkLabel: "Open follow-up draft",
        engine: json.engine ?? "rules",
      });
    } catch {
      setError("Could not create follow-up draft.");
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handleAddTaskToCalendar(card: BoardCard) {
    const task = card.nextFollowUpTask;
    if (!task || calendarBusyTaskId) return;
    setCalendarBusyTaskId(task.id);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(task.id)}/calendar`,
        { method: "POST" }
      );
      const json = (await res.json()) as {
        task?: { calendarEventId: string | null };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.task) {
        setError(
          json.error?.message ??
            "Connect Google Calendar in Settings to add follow-up events."
        );
        return;
      }

      setBoard((prev) => ({
        ...prev,
        columns: {
          ...prev.columns,
          sent: prev.columns.sent.map((item) =>
            item.draftId === card.draftId && item.nextFollowUpTask
              ? {
                  ...item,
                  nextFollowUpTask: {
                    ...item.nextFollowUpTask,
                    calendarEventId: json.task!.calendarEventId,
                  },
                }
              : item
          ),
        },
      }));
      setNotice({
        text: `Added follow-up reminder for ${card.personName} to Google Calendar.`,
        href: "/tasks",
        linkLabel: "Open Tasks",
      });
    } catch {
      setError("Could not add follow-up reminder to Google Calendar.");
    } finally {
      setCalendarBusyTaskId(null);
    }
  }

  async function handleSuggestReply(card: BoardCard) {
    const replyText = (replyTextsByDraft[card.draftId] ?? "").trim();
    if (!replyText || replyBusyDraftId) return;
    setReplyBusyDraftId(card.draftId);
    setError(null);

    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(card.draftId)}/reply-suggest`,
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
        setError(
          json.error?.message ?? "Could not suggest a response right now."
        );
        return;
      }

      setReplySuggestionsByDraft((prev) => ({
        ...prev,
        [card.draftId]: {
          subject: json.subject ?? `Re: ${card.subject}`,
          body: json.body!,
          engine: json.engine ?? "rules",
          factCheck: json.factCheck!,
        },
      }));
    } catch {
      setError("Could not suggest a response right now.");
    } finally {
      setReplyBusyDraftId(null);
    }
  }

  async function handleCopySuggestedReply(
    draftId: string,
    suggestion: { subject: string; body: string }
  ) {
    try {
      await navigator.clipboard.writeText(
        `Subject: ${suggestion.subject}\n\n${suggestion.body}`
      );
      setCopiedReplyDraftId(draftId);
      setTimeout(() => setCopiedReplyDraftId(null), 2000);
    } catch {
      setError("Clipboard permission denied. Select and copy the text manually.");
    }
  }

  function handleDrop(targetColumn: BoardColumnId) {
    setDragOverColumn(null);
    if (!draggedCard || draggedCard.from === targetColumn) {
      setDraggedCard(null);
      return;
    }

    const { draftId } = draggedCard;
    setDraggedCard(null);

    if (targetColumn === "sent") {
      void runCardAction(draftId, "mark_sent");
    } else if (targetColumn === "replied") {
      void runCardAction(draftId, "mark_replied");
    } else {
      void runCardAction(draftId, "back_to_drafted");
    }
  }

  const anyOpens =
    openTrackingEnabled ||
    board.columns.sent.some((c) => c.openCount > 0) ||
    board.columns.replied.some((c) => c.openCount > 0);

  return (
    <div className="space-y-4">
      <div className="clay-card-soft flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
          {gmailConnected ? (
            <span>
              Last synced:{" "}
              <strong className="font-semibold text-[var(--text-primary)]">
                {formatSyncTime(lastSyncedAt)}
              </strong>
            </span>
          ) : (
            <span>
              {gmailRevoked
                ? "Gmail access needs reconnecting for reply sync."
                : "Connect Gmail in Settings for automatic reply sync."}
            </span>
          )}
          {!gmailConnected ? (
            <Link
              href="/settings"
              className="clay-focus inline-flex min-h-10 items-center font-semibold text-[var(--text-primary)] underline-offset-2 hover:underline sm:min-h-0"
            >
              Open Settings
            </Link>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingSendsCount > 0 ? (
            <Link
              href="/settings#agent-requests"
              className="clay-chip-butter clay-focus inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
            >
              <Robot size={13} weight="bold" aria-hidden="true" />
              <span>
                {pendingSendsCount} pending agent{" "}
                {pendingSendsCount === 1 ? "send" : "sends"}
              </span>
            </Link>
          ) : null}

          <a
            href="/api/track/export"
            download
            className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold sm:py-1.5"
          >
            <DownloadSimple size={13} weight="bold" aria-hidden="true" />
            <span>Export CSV</span>
          </a>

          <button
            type="button"
            disabled={syncing || !gmailConnected}
            onClick={() => void runReplySync(false)}
            className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
          >
            <ArrowsClockwise
              size={13}
              weight="bold"
              aria-hidden="true"
              className={syncing ? "animate-spin" : ""}
            />
            <span>{syncing ? "Syncing..." : "Sync replies"}</span>
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="clay-chip-peach flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-medium"
        >
          <WarningCircle size={16} weight="bold" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className="clay-chip-sage flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-medium"
        >
          <span className="inline-flex flex-wrap items-center gap-2">
            <CheckCircle size={15} weight="bold" aria-hidden="true" />
            <span>{notice.text}</span>
            {notice.engine ? (
              <EngineBadge
                engine={notice.engine}
                compact
                title="Follow-up engine"
              />
            ) : null}
          </span>
          {notice.href && notice.linkLabel ? (
            <Link
              href={notice.href}
              className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1 px-3 py-1.5 text-[11px] font-semibold sm:min-h-8 sm:py-1"
            >
              <span>{notice.linkLabel}</span>
              <ArrowRight size={12} weight="bold" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {COLUMNS.map((column) => {
          const cards = board.columns[column.id];
          const count = board.counts[column.id];
          const isDropTarget = dragOverColumn === column.id;

          return (
            <section
              key={column.id}
              aria-label={`${column.title} column (${count})`}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverColumn !== column.id) {
                  setDragOverColumn(column.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverColumn === column.id) {
                  setDragOverColumn(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDrop(column.id);
              }}
              className={`clay-card flex min-h-[16rem] flex-col gap-4 p-4 sm:p-5 ${
                isDropTarget ? "ring-2 ring-[var(--text-primary)]" : ""
              }`}
            >
              <header className="flex items-center justify-between gap-2 border-b border-[var(--border-clay)] pb-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`${column.chipClass} px-3 py-1 text-xs font-semibold`}
                  >
                    {column.title}
                  </span>
                </div>
                <span
                  aria-label={`${column.title} count`}
                  className="clay-inset px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-secondary)]"
                >
                  {count}
                </span>
              </header>

              {cards.length === 0 ? (
                <p className="clay-inset px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                  {column.emptyHint}
                </p>
              ) : (
                <ul className="space-y-3">
                  {cards.map((card) => {
                    const isBusy = busyDraftId === card.draftId;
                    const isPrimaryCard = primaryDraftId === card.draftId;
                    const noteDraft = notesByDraft[card.draftId] ?? "";
                    const latestFollowUpId =
                      card.followUpDraftIds[card.followUpDraftIds.length - 1] ??
                      null;

                    return (
                      <li
                        key={card.draftId}
                        id={`card-${card.draftId}`}
                        draggable={!isBusy}
                        onDragStart={() =>
                          setDraggedCard({
                            draftId: card.draftId,
                            from: column.id,
                          })
                        }
                        onDragEnd={() => {
                          setDraggedCard(null);
                          setDragOverColumn(null);
                        }}
                        className="clay-card-soft space-y-3 p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <Link
                              href={`/emails/${card.draftId}`}
                              className="clay-focus inline-flex min-h-10 items-center rounded-md text-sm font-semibold hover:underline sm:min-h-0"
                            >
                              {card.personName}
                            </Link>
                            {card.followUpOfDraftId ? (
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="clay-chip-lilac px-2 py-0.5 text-[10px] font-semibold">
                                  Follow-up
                                </span>
                                {card.engine ? (
                                  <EngineBadge
                                    engine={card.engine}
                                    compact
                                    title="Follow-up engine"
                                  />
                                ) : null}
                              </div>
                            ) : null}
                          </div>

                          <p className="text-xs text-[var(--text-secondary)]">
                            {card.companyName}
                            {card.personRole ? ` · ${card.personRole}` : ""}
                          </p>

                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {card.subject}
                          </p>

                          {card.toEmail ? (
                            <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                              To: {card.toEmail}
                            </p>
                          ) : null}
                        </div>

                        {/* Column metadata: Sent follow-up timing / Replied date / Notes */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {column.id === "sent" && card.followUp ? (
                            <span
                              className={`${followUpChipClass(card)} inline-flex items-center gap-1 px-2.5 py-0.5 font-semibold`}
                            >
                              <Clock
                                size={12}
                                weight="bold"
                                aria-hidden="true"
                              />
                              <span>{card.followUp.tag}</span>
                              <span className="opacity-75">
                                · Day {card.followUp.step}
                              </span>
                            </span>
                          ) : null}

                          {column.id === "sent" && card.nextFollowUpTask ? (
                            <span className="clay-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[var(--text-secondary)]">
                              <Clock size={11} aria-hidden="true" />
                              <span>
                                Next: {formatShortDate(card.nextFollowUpTask.dueAt)}
                              </span>
                            </span>
                          ) : null}

                          {column.id === "sent" &&
                          card.nextFollowUpTask?.calendarEventId ? (
                            <Link
                              href="/tasks"
                              className="clay-chip-sage clay-focus inline-flex min-h-10 items-center gap-1 px-2.5 py-1 text-[11px] font-semibold hover:underline sm:min-h-0 sm:py-0.5"
                            >
                              <CalendarCheck
                                size={11}
                                weight="bold"
                                aria-hidden="true"
                              />
                              <span>In Calendar</span>
                            </Link>
                          ) : null}

                          {column.id === "sent" && card.sentAt ? (
                            <span className="clay-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[var(--text-secondary)]">
                              <CalendarBlank size={11} aria-hidden="true" />
                              <span>Sent {formatShortDate(card.sentAt)}</span>
                            </span>
                          ) : null}

                          {column.id === "replied" && card.repliedAt ? (
                            <span className="clay-chip-sage inline-flex items-center gap-1 px-2.5 py-0.5 font-medium">
                              <CheckCircle
                                size={11}
                                weight="bold"
                                aria-hidden="true"
                              />
                              <span>
                                Replied {formatShortDate(card.repliedAt)}
                              </span>
                            </span>
                          ) : null}

                          {column.id === "replied" && card.meetingBookedAt ? (
                            <span className="clay-chip-lilac inline-flex items-center gap-1 px-2.5 py-0.5 font-semibold">
                              <CalendarCheck
                                size={11}
                                weight="bold"
                                aria-hidden="true"
                              />
                              <span>Meeting booked</span>
                            </span>
                          ) : null}

                          {card.threadId ? (
                            <span
                              title={`Gmail thread ${card.threadId}`}
                              className="clay-pill inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                            >
                              Gmail
                            </span>
                          ) : null}

                          {card.openCount > 0 ? (
                            <span
                              title="Approximate count; Gmail image proxy and privacy features can affect opens."
                              className="clay-chip-lilac inline-flex items-center gap-1 px-2.5 py-0.5 font-semibold"
                            >
                              <Eye size={11} weight="bold" aria-hidden="true" />
                              <span>
                                Opened {card.openCount}{" "}
                                {card.openCount === 1 ? "time" : "times"}
                              </span>
                            </span>
                          ) : null}

                          {card.toEmail &&
                          isRecipientBlockedByDnc(card.toEmail, dncEntries) ? (
                            <span className="clay-chip-peach inline-flex items-center gap-1 px-2.5 py-0.5 font-semibold">
                              <Prohibit
                                size={11}
                                weight="bold"
                                aria-hidden="true"
                              />
                              <span>Blocked (DNC)</span>
                            </span>
                          ) : null}

                          {latestFollowUpId ? (
                            <Link
                              href={`/emails/${latestFollowUpId}`}
                              className="clay-pill clay-focus inline-flex min-h-10 items-center gap-1 px-2.5 py-1 font-medium text-[var(--text-secondary)] hover:underline sm:min-h-0 sm:py-0.5"
                            >
                              <EnvelopeSimple size={11} aria-hidden="true" />
                              <span>Open follow-up</span>
                            </Link>
                          ) : null}
                        </div>

                        {column.id === "replied" && card.replyFrom ? (
                          <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                            Reply from: {card.replyFrom}
                          </p>
                        ) : null}

                        {card.latestNote ? (
                          <p className="clay-inset px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                            Note: {card.latestNote}
                          </p>
                        ) : null}

                        {/* Optional one-line note field for Drafted / Sent cards */}
                        {column.id !== "replied" ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={noteDraft}
                              disabled={isBusy}
                              onChange={(e) =>
                                setNotesByDraft((prev) => ({
                                  ...prev,
                                  [card.draftId]: e.target.value,
                                }))
                              }
                              aria-label={`Optional note for ${card.personName}`}
                              placeholder={
                                column.id === "drafted"
                                  ? "Optional note..."
                                  : "One-line reply or follow-up note..."
                              }
                              className="clay-inset clay-focus min-h-10 min-w-0 flex-1 px-3 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:py-1.5 sm:text-xs"
                            />
                            {noteDraft.trim().length > 0 ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void runCardAction(card.draftId, "add_note")
                                }
                                className="clay-btn-secondary clay-focus inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 px-3 py-2 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:px-2.5 sm:py-1.5"
                                title="Save note without moving card"
                              >
                                <NotePencil
                                  size={12}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                                <span>Save</span>
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <div className="space-y-2 border-t border-[var(--border-clay)] pt-2">
                            <label
                              htmlFor={`reply-paste-${card.draftId}`}
                              className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                            >
                              Paste their reply
                            </label>
                            <textarea
                              id={`reply-paste-${card.draftId}`}
                              rows={3}
                              value={replyTextsByDraft[card.draftId] ?? ""}
                              disabled={replyBusyDraftId === card.draftId}
                              onChange={(e) =>
                                setReplyTextsByDraft((prev) => ({
                                  ...prev,
                                  [card.draftId]: e.target.value,
                                }))
                              }
                              placeholder="Paste the founder's reply to get a grounded response..."
                              className="clay-inset clay-focus w-full resize-y px-3 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-xs"
                            />
                            <button
                              type="button"
                              disabled={
                                replyBusyDraftId === card.draftId ||
                                !(replyTextsByDraft[card.draftId] ?? "").trim()
                              }
                              onClick={() => void handleSuggestReply(card)}
                              className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:px-3 sm:py-1.5"
                            >
                              <Sparkle
                                size={12}
                                weight="bold"
                                aria-hidden="true"
                              />
                              <span>
                                {replyBusyDraftId === card.draftId
                                  ? "Drafting..."
                                  : "Suggest response"}
                              </span>
                            </button>

                            {replySuggestionsByDraft[card.draftId] ? (
                              <div className="clay-inset space-y-2 p-3 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="font-semibold text-[var(--text-primary)]">
                                    Suggested response
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <EngineBadge
                                      engine={
                                        replySuggestionsByDraft[card.draftId]!
                                          .engine
                                      }
                                      compact
                                      title="Reply engine"
                                    />
                                    <span
                                      className={`${
                                        replySuggestionsByDraft[card.draftId]!
                                          .factCheck.allBacked
                                          ? "clay-chip-sage"
                                          : "clay-chip-peach"
                                      } px-2 py-0.5 text-[10px] font-semibold`}
                                    >
                                      {
                                        replySuggestionsByDraft[card.draftId]!
                                          .factCheck.pillLabel
                                      }
                                    </span>
                                  </div>
                                </div>

                                <p className="font-medium text-[var(--text-secondary)]">
                                  Subject:{" "}
                                  {
                                    replySuggestionsByDraft[card.draftId]!
                                      .subject
                                  }
                                </p>

                                <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]">
                                  {replySuggestionsByDraft[card.draftId]!.body}
                                </p>

                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopySuggestedReply(
                                      card.draftId,
                                      replySuggestionsByDraft[card.draftId]!
                                    )
                                  }
                                  className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-[11px] font-semibold sm:min-h-8 sm:px-2.5 sm:py-1"
                                >
                                  {copiedReplyDraftId === card.draftId ? (
                                    <Check
                                      size={11}
                                      weight="bold"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Copy
                                      size={11}
                                      weight="bold"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>
                                    {copiedReplyDraftId === card.draftId
                                      ? "Copied"
                                      : "Copy response"}
                                  </span>
                                </button>
                              </div>
                            ) : null}
                          </div>
                        )}

                        {/* Keyboard-accessible move & follow-up buttons */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {column.id === "drafted" ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-label={`Mark ${card.personName} as sent`}
                              onClick={() =>
                                void runCardAction(card.draftId, "mark_sent")
                              }
                              className={`${
                                isPrimaryCard
                                  ? "clay-btn-primary"
                                  : "clay-btn-secondary"
                              } clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5`}
                            >
                              <PaperPlaneTilt
                                size={13}
                                weight="bold"
                                aria-hidden="true"
                              />
                              <span>
                                {isBusy ? "Updating..." : "Mark as sent"}
                              </span>
                            </button>
                          ) : null}

                          {column.id === "sent" ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={`Mark ${card.personName} replied`}
                                onClick={() =>
                                  void runCardAction(
                                    card.draftId,
                                    "mark_replied"
                                  )
                                }
                                className={`${
                                  isPrimaryCard
                                    ? "clay-btn-primary"
                                    : "clay-btn-secondary"
                                } clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5`}
                              >
                                <CheckCircle
                                  size={13}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                                <span>Mark replied</span>
                              </button>

                              {card.sentAt ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  aria-label={`Draft follow-up for ${card.personName}`}
                                  onClick={() => void handleDraftFollowUp(card)}
                                  className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                                >
                                  <Sparkle
                                    size={13}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Draft follow-up</span>
                                </button>
                              ) : null}

                              {card.nextFollowUpTask &&
                              !card.nextFollowUpTask.calendarEventId ? (
                                <button
                                  type="button"
                                  disabled={
                                    isBusy ||
                                    calendarBusyTaskId ===
                                      card.nextFollowUpTask.id
                                  }
                                  aria-label={`Add follow-up for ${card.personName} to Calendar`}
                                  onClick={() =>
                                    void handleAddTaskToCalendar(card)
                                  }
                                  className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                                >
                                  <CalendarPlus
                                    size={13}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {calendarBusyTaskId ===
                                    card.nextFollowUpTask.id
                                      ? "Adding..."
                                      : "Add to Calendar"}
                                  </span>
                                </button>
                              ) : null}

                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={`Move ${card.personName} back to drafted`}
                                onClick={() =>
                                  void runCardAction(
                                    card.draftId,
                                    "back_to_drafted"
                                  )
                                }
                                className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-xs font-medium text-[var(--text-secondary)] disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                              >
                                <ArrowLeft
                                  size={12}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                                <span>Back to drafted</span>
                              </button>
                            </>
                          ) : null}

                          {column.id === "replied" ? (
                            <>
                              {!card.meetingBookedAt ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  aria-label={`Mark meeting booked for ${card.personName}`}
                                  onClick={() =>
                                    void runCardAction(
                                      card.draftId,
                                      "meeting_booked"
                                    )
                                  }
                                  className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                                >
                                  <CalendarCheck
                                    size={13}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Meeting booked</span>
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={`Move ${card.personName} back to drafted`}
                                onClick={() =>
                                  void runCardAction(
                                    card.draftId,
                                    "back_to_drafted"
                                  )
                                }
                                className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                              >
                                <ArrowUUpLeft
                                  size={13}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                                <span>Back to drafted</span>
                              </button>
                            </>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      {anyOpens ? (
        <p className="text-xs text-[var(--text-muted)]">
          Note: Gmail image proxies and email privacy protections make open
          counts approximate.
        </p>
      ) : null}
    </div>
  );
}
