"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle,
  Copy,
  EnvelopeSimple,
  Keyboard,
  PaperPlaneTilt,
  PencilSimple,
  Prohibit,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EngineBadge } from "@/components/ui/engine-badge";
import {
  isTypingInputTarget,
  resolveTriageKeyAction,
} from "@/lib/draft/triage";
import { isRecipientBlockedByDnc } from "@/lib/email/dnc";
import type {
  Company,
  DoNotContactEntry,
  Draft,
  Person,
} from "@/lib/types";

export interface TriageDraftItem {
  draft: Draft;
  person: Person;
  company: Company;
  factCheck: {
    allBacked: boolean;
    unsupportedCount: number;
    pillLabel: string;
  };
}

interface TriageGmailStatus {
  connected: boolean;
  revoked: boolean;
  googleEmail: string | null;
  dailyCap: number;
  sentTodayCount: number;
}

interface DraftTriageProps {
  initialItems: TriageDraftItem[];
  initialGmailStatus: TriageGmailStatus;
  dncEntries: DoNotContactEntry[];
  sessionEmail: string | null;
  emailConfigured: boolean;
  skippedCount?: number;
}

export function DraftTriage({
  initialItems,
  initialGmailStatus,
  dncEntries,
  sessionEmail,
  emailConfigured,
  skippedCount = 0,
}: DraftTriageProps) {
  const router = useRouter();
  const [items, setItems] = useState<TriageDraftItem[]>(initialItems);
  const [index, setIndex] = useState(0);
  const [gmailStatus, setGmailStatus] =
    useState<TriageGmailStatus>(initialGmailStatus);
  const [isEmailConfigured, setIsEmailConfigured] = useState(emailConfigured);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [recipientInput, setRecipientInput] = useState("");
  const [sending, setSending] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: "success" | "warning" | "error";
    text: string;
  } | null>(
    skippedCount > 0
      ? {
          type: "warning",
          text: `${skippedCount} selected ${
            skippedCount === 1 ? "founder was" : "founders were"
          } skipped (already drafted or on do-not-contact list).`,
        }
      : null
  );

  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const idempotencyKeyRef = useRef<string>("");

  const current = items[index] ?? null;

  useEffect(() => {
    if (!current) return;
    idempotencyKeyRef.current = `triage-${current.draft.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }, [current]);

  const activeToEmail = useMemo(() => {
    if (!current) return "";
    return current.draft.toEmail ?? current.person.email ?? "";
  }, [current]);

  const dncMatch = useMemo(() => {
    const candidate = (confirmOpen ? recipientInput : activeToEmail).trim();
    if (!candidate) return null;
    return isRecipientBlockedByDnc(candidate, dncEntries);
  }, [confirmOpen, recipientInput, activeToEmail, dncEntries]);

  const handlePrev = useCallback(() => {
    setIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const handleNext = useCallback(() => {
    setIndex((prev) => Math.min(items.length - 1, prev + 1));
  }, [items.length]);

  const handleEdit = useCallback(() => {
    if (!current) return;
    router.push(`/emails/${current.draft.id}`);
  }, [current, router]);

  const handleCopy = useCallback(async () => {
    if (!current) return;
    const text = current.draft.subject.trim()
      ? `Subject: ${current.draft.subject}\n\n${current.draft.body}`
      : current.draft.body;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(current.draft.id);
      setToast({
        type: "success",
        text: `Copied subject and body for ${current.person.name}.`,
      });
      setTimeout(() => {
        setCopiedId((prev) => (prev === current.draft.id ? null : prev));
      }, 2000);
    } catch {
      setToast({
        type: "error",
        text: "Clipboard access failed. Open editor to copy manually.",
      });
    }
  }, [current]);

  const handleOpenSendConfirm = useCallback(() => {
    if (!current) return;
    if (current.draft.status === "sent" || current.draft.status === "replied") {
      setToast({
        type: "warning",
        text: `${current.person.name}'s draft has already been sent.`,
      });
      return;
    }
    setRecipientInput(current.draft.toEmail ?? current.person.email ?? "");
    setDialogError(null);
    setConfirmOpen(true);
  }, [current]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const action = resolveTriageKeyAction({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        isTyping: isTypingInputTarget(
          event.target as Parameters<typeof isTypingInputTarget>[0]
        ),
        dialogOpen: confirmOpen,
      });

      if (!action) return;
      event.preventDefault();

      switch (action.type) {
        case "next":
          handleNext();
          break;
        case "prev":
          handlePrev();
          break;
        case "edit":
          handleEdit();
          break;
        case "send":
          handleOpenSendConfirm();
          break;
        case "copy":
          void handleCopy();
          break;
        case "close_dialog":
          if (!sending) {
            setConfirmOpen(false);
          }
          break;
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    confirmOpen,
    sending,
    handleNext,
    handlePrev,
    handleEdit,
    handleOpenSendConfirm,
    handleCopy,
  ]);

  useEffect(() => {
    if (!confirmOpen) return;
    const frame = requestAnimationFrame(() => {
      const dialog = confirmDialogRef.current;
      if (!dialog) return;
      const target = dialog.querySelector<HTMLElement>(
        "button:not([disabled]), input:not([disabled])"
      );
      target?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [confirmOpen]);

  function markLocalDraftSent(draftId: string, toEmailValue?: string) {
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) =>
        item.draft.id === draftId
          ? {
              ...item,
              draft: {
                ...item.draft,
                status: "sent",
                sentAt: nowIso,
                ...(toEmailValue !== undefined
                  ? { toEmail: toEmailValue || null }
                  : {}),
              },
            }
          : item
      )
    );
  }

  async function markQueuedFallback(draftId: string, personName: string) {
    const trackRes = await fetch(`/api/track/${draftId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "mark_sent",
        note: "Queued / marked sent from triage (Gmail not connected)",
      }),
    });
    const trackData = (await trackRes.json()) as {
      error?: { message?: string };
    };
    if (!trackRes.ok) {
      const msg =
        trackData.error?.message ?? "Could not mark draft as queued on board.";
      setDialogError(msg);
      setToast({ type: "error", text: msg });
      return;
    }

    markLocalDraftSent(draftId);
    setConfirmOpen(false);
    setToast({
      type: "warning",
      text: `Gmail not connected — marked ${personName}'s draft as queued/sent on your board.`,
    });
  }

  async function handleConfirmSend() {
    if (!current || sending) return;
    const trimmedTo = recipientInput.trim();
    const blocked = trimmedTo
      ? isRecipientBlockedByDnc(trimmedTo, dncEntries)
      : null;
    if (blocked) {
      const msg = `Blocked by do-not-contact list (${blocked.entry}).`;
      setDialogError(msg);
      setToast({ type: "error", text: msg });
      return;
    }

    setSending(true);
    setDialogError(null);

    try {
      if (gmailStatus.connected && !gmailStatus.revoked) {
        if (!trimmedTo) {
          setDialogError("Enter a recipient email address before sending.");
          return;
        }
        if (gmailStatus.sentTodayCount >= gmailStatus.dailyCap) {
          const msg = `Daily Gmail cap reached (${gmailStatus.dailyCap} sends/day). Try again after midnight IST.`;
          setDialogError(msg);
          setToast({ type: "error", text: msg });
          return;
        }

        const res = await fetch(`/api/drafts/${current.draft.id}/gmail-send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: trimmedTo,
            confirm: true,
            idempotencyKey:
              idempotencyKeyRef.current ||
              `triage-${current.draft.id}-${Date.now()}`,
          }),
        });
        const data = (await res.json()) as {
          status?: string;
          duplicate?: boolean;
          to?: string;
          error?: { code?: string; message?: string };
        };

        if (!res.ok) {
          const code = data.error?.code;
          const msg =
            data.error?.message ?? "Could not send email via Gmail right now.";
          if (
            code === "GMAIL_NOT_CONNECTED" ||
            code === "reconnect_required"
          ) {
            setGmailStatus((prev) => ({
              ...prev,
              connected: false,
              revoked: code === "reconnect_required",
            }));
          }
          setDialogError(msg);
          setToast({ type: "error", text: msg });
          return;
        }

        markLocalDraftSent(current.draft.id, trimmedTo);
        if (!data.duplicate) {
          setGmailStatus((prev) => ({
            ...prev,
            sentTodayCount: prev.sentTodayCount + 1,
          }));
        }
        setConfirmOpen(false);
        setToast({
          type: "success",
          text: `Sent via Gmail to ${data.to ?? trimmedTo}.`,
        });
        return;
      }

      // Fallback when Gmail is not connected: self test send if configured, else mark queued/sent on board
      if (isEmailConfigured && sessionEmail) {
        const res = await fetch(`/api/drafts/${current.draft.id}/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const data = (await res.json()) as {
          id?: string;
          error?: { code?: string; message?: string };
        };

        if (res.status === 503) {
          setIsEmailConfigured(false);
          await markQueuedFallback(current.draft.id, current.person.name);
          return;
        }

        if (!res.ok || !data.id) {
          const msg =
            data.error?.message ?? "Could not send test copy right now.";
          setDialogError(msg);
          setToast({ type: "error", text: msg });
          return;
        }

        markLocalDraftSent(current.draft.id);
        setConfirmOpen(false);
        setToast({
          type: "warning",
          text: `Gmail not connected — sent test copy to ${sessionEmail} and marked ${current.person.name}'s draft as sent.`,
        });
        return;
      }

      await markQueuedFallback(current.draft.id, current.person.name);
    } catch {
      const msg = "Could not complete send right now. Please try again.";
      setDialogError(msg);
      setToast({ type: "error", text: msg });
    } finally {
      setSending(false);
    }
  }

  if (items.length === 0 || !current) {
    return (
      <section className="clay-card space-y-4 p-8 text-center sm:p-10">
        <span className="clay-chip-lilac mx-auto inline-flex h-11 w-11 items-center justify-center">
          <EnvelopeSimple size={22} weight="duotone" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">
            No drafts to triage
          </h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Select founders from Matches to batch draft, or open your saved
            drafts list.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <Link
            href="/matches"
            className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-xs font-semibold"
          >
            <span>Go to Matches</span>
          </Link>
          <Link
            href="/emails"
            className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-xs font-semibold"
          >
            <span>View all drafts</span>
          </Link>
        </div>
      </section>
    );
  }

  const isAlreadySent =
    current.draft.status === "sent" || current.draft.status === "replied";
  const gmailReady = gmailStatus.connected && !gmailStatus.revoked;

  return (
    <div className="space-y-4">
      {toast ? (
        <div
          role={toast.type === "error" ? "alert" : "status"}
          aria-live="polite"
          className={`${
            toast.type === "success"
              ? "clay-chip-sage"
              : toast.type === "warning"
                ? "clay-chip-butter"
                : "clay-chip-peach"
          } flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-medium`}
        >
          <span className="flex items-center gap-2">
            {toast.type === "success" ? (
              <CheckCircle size={16} weight="bold" aria-hidden="true" />
            ) : toast.type === "warning" ? (
              <Warning size={16} weight="bold" aria-hidden="true" />
            ) : (
              <WarningCircle size={16} weight="bold" aria-hidden="true" />
            )}
            <span>{toast.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full"
          >
            <X size={13} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Progress + Shortcut Legend */}
      <div className="clay-card-soft flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="clay-chip-lilac px-3 py-1 font-mono font-semibold">
            {index + 1} / {items.length}
          </span>
          <span className="text-[var(--text-secondary)]">
            {gmailReady
              ? `Gmail connected (${gmailStatus.sentTodayCount}/${gmailStatus.dailyCap} sent today)`
              : "Gmail not connected — send marks queued/test copy"}
          </span>
        </div>

        <div
          aria-label="Keyboard shortcuts"
          className="hidden flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] md:flex"
        >
          <Keyboard size={14} weight="bold" aria-hidden="true" />
          <span>
            <kbd className="clay-pill px-1.5 py-0.5 font-mono text-[10px]">J</kbd>{" "}
            Next
          </span>
          <span>
            <kbd className="clay-pill px-1.5 py-0.5 font-mono text-[10px]">K</kbd>{" "}
            Prev
          </span>
          <span>
            <kbd className="clay-pill px-1.5 py-0.5 font-mono text-[10px]">E</kbd>{" "}
            Edit
          </span>
          <span>
            <kbd className="clay-pill px-1.5 py-0.5 font-mono text-[10px]">S</kbd>{" "}
            Send
          </span>
          <span>
            <kbd className="clay-pill px-1.5 py-0.5 font-mono text-[10px]">C</kbd>{" "}
            Copy
          </span>
        </div>
      </div>

      {/* Main Draft Card */}
      <article className="clay-card space-y-5 p-5 sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-clay)] pb-4">
          <div className="min-w-0 space-y-1">
            <h2 className="text-xl font-semibold tracking-tight">
              {current.person.name}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {current.person.role} @ {current.company.name} ·{" "}
              {current.person.location}
            </p>
            <p className="font-mono text-xs text-[var(--text-muted)] break-all">
              To: {activeToEmail || "No recipient email yet"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {current.draft.engine ? (
              <EngineBadge engine={current.draft.engine} />
            ) : null}
            <span
              className={`${
                current.factCheck.allBacked
                  ? "clay-chip-sage"
                  : "clay-chip-peach"
              } px-2.5 py-1 text-[11px] font-semibold`}
            >
              {current.factCheck.pillLabel}
            </span>
            {isAlreadySent ? (
              <span className="clay-chip-sky px-2.5 py-1 text-[11px] font-semibold">
                {current.draft.status === "replied" ? "Replied" : "Sent"}
              </span>
            ) : null}
          </div>
        </header>

        {dncMatch ? (
          <div
            role="alert"
            className="clay-chip-peach flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-medium"
          >
            <Prohibit size={15} weight="bold" aria-hidden="true" />
            <span>
              Blocked by do-not-contact list ({dncMatch.entry}). Sending is
              disabled for this recipient.
            </span>
          </div>
        ) : null}

        <div className="space-y-3">
          <div className="clay-inset px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Subject
            </p>
            <p className="mt-1 text-sm font-semibold text-[var(--text-primary)] break-words">
              {current.draft.subject || "(No subject)"}
            </p>
          </div>

          <div className="clay-inset px-4 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Body
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)] break-words">
              {current.draft.body || "(Empty body)"}
            </p>
          </div>
        </div>

        {/* On-screen action buttons (accessible on mobile + desktop) */}
        <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-clay)] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={index === 0}
              onClick={handlePrev}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowLeft size={14} weight="bold" aria-hidden="true" />
              <span>Prev</span>
              <kbd className="hidden rounded px-1 font-mono text-[10px] text-[var(--text-muted)] md:inline">
                K
              </kbd>
            </button>

            <button
              type="button"
              disabled={index >= items.length - 1}
              onClick={handleNext}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Next</span>
              <ArrowRight size={14} weight="bold" aria-hidden="true" />
              <kbd className="hidden rounded px-1 font-mono text-[10px] text-[var(--text-muted)] md:inline">
                J
              </kbd>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold"
            >
              {copiedId === current.draft.id ? (
                <Check size={14} weight="bold" aria-hidden="true" />
              ) : (
                <Copy size={14} weight="bold" aria-hidden="true" />
              )}
              <span>{copiedId === current.draft.id ? "Copied" : "Copy"}</span>
              <kbd className="hidden rounded px-1 font-mono text-[10px] text-[var(--text-muted)] md:inline">
                C
              </kbd>
            </button>

            <Link
              href={`/emails/${current.draft.id}`}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold"
            >
              <PencilSimple size={14} weight="bold" aria-hidden="true" />
              <span>Edit</span>
              <kbd className="hidden rounded px-1 font-mono text-[10px] text-[var(--text-muted)] md:inline">
                E
              </kbd>
            </Link>

            <button
              type="button"
              disabled={isAlreadySent || Boolean(dncMatch)}
              onClick={handleOpenSendConfirm}
              className="clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-5 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <PaperPlaneTilt size={14} weight="bold" aria-hidden="true" />
              <span>{isAlreadySent ? "Sent" : "Send"}</span>
              <kbd className="hidden rounded px-1 font-mono text-[10px] opacity-75 md:inline">
                S
              </kbd>
            </button>
          </div>
        </footer>
      </article>

      {/* Send Confirmation Modal */}
      {confirmOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !sending) {
              setConfirmOpen(false);
            }
          }}
        >
          <div
            ref={confirmDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="triage-send-dialog-title"
            className="clay-card w-full max-w-md space-y-4 p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3
                  id="triage-send-dialog-title"
                  className="text-lg font-semibold tracking-tight"
                >
                  {gmailReady ? "Confirm Gmail send" : "Confirm send fallback"}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {gmailReady
                    ? `Send from ${gmailStatus.googleEmail ?? "your Gmail"} (${gmailStatus.sentTodayCount}/${gmailStatus.dailyCap} sent today).`
                    : isEmailConfigured && sessionEmail
                      ? `Gmail is not connected. Confirm to send a test copy to ${sessionEmail} and mark as sent.`
                      : "Gmail is not connected. Confirm to mark this draft as queued/sent on your board."}
                </p>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={() => setConfirmOpen(false)}
                aria-label="Close send confirmation"
                className="clay-btn-secondary clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center"
              >
                <X size={14} weight="bold" aria-hidden="true" />
              </button>
            </div>

            {gmailReady ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="triage-recipient-email"
                  className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]"
                >
                  Recipient email
                </label>
                <input
                  id="triage-recipient-email"
                  type="email"
                  value={recipientInput}
                  onChange={(e) => setRecipientInput(e.target.value)}
                  placeholder="founder@company.com"
                  className="clay-inset clay-focus min-h-11 w-full px-3.5 py-2.5 text-base text-[var(--text-primary)] sm:text-sm"
                />
              </div>
            ) : null}

            <div className="clay-inset space-y-1 px-3.5 py-2.5 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {current.draft.subject}
              </p>
              <p className="text-[var(--text-secondary)]">
                For {current.person.name} ({current.company.name})
              </p>
            </div>

            {dialogError ? (
              <div
                role="alert"
                className="clay-chip-peach flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium"
              >
                <WarningCircle size={15} weight="bold" aria-hidden="true" />
                <span>{dialogError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={sending}
                onClick={() => setConfirmOpen(false)}
                className="clay-btn-secondary clay-focus min-h-11 cursor-pointer px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sending || Boolean(dncMatch)}
                onClick={() => void handleConfirmSend()}
                className="clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PaperPlaneTilt size={14} weight="bold" aria-hidden="true" />
                <span>
                  {sending
                    ? "Sending..."
                    : gmailReady
                      ? "Confirm & send"
                      : isEmailConfigured && sessionEmail
                        ? "Send test & mark sent"
                        : "Mark queued / sent"}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
