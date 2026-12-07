"use client";

import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  Copy,
  Cpu,
  EnvelopeOpen,
  Eye,
  Feather,
  FloppyDisk,
  GitDiff,
  MinusCircle,
  PaperPlaneTilt,
  Sparkle,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmailConfidenceBadge } from "@/components/ui/email-confidence-badge";
import { diffWords } from "@/lib/draft/diff";
import { factCheckDraft } from "@/lib/draft/factcheck";
import type { AllowedFact } from "@/lib/draft/facts";
import type {
  Draft,
  DraftEngine,
  DraftSentence,
  DraftTone,
} from "@/lib/types";

interface DraftEditorProps {
  initialDraft: Draft;
  personId: string;
  allowedFacts: AllowedFact[];
  recipientEmail: string | null;
  sessionEmail: string | null;
  emailConfigured: boolean;
  defaultTone?: DraftTone;
}

type DrawerMode = "factcheck" | "changes" | null;

function formatSentTimestamp(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

const TONE_OPTIONS: Array<{ id: DraftTone; label: string; hint: string }> = [
  { id: "short", label: "Short", hint: "3-4 sentences, direct ask" },
  { id: "warm", label: "Warm", hint: "5-6 sentences, curiosity" },
  { id: "bold", label: "Bold", hint: "Confident, one clear claim" },
];

/**
 * Claymorphic cold-email editor with tone switching, deterministic/LLM
 * regeneration, live sentence fact-checking, word-level diff, and mailto/copy.
 */
export function DraftEditor({
  initialDraft,
  personId,
  allowedFacts,
  recipientEmail,
  sessionEmail,
  emailConfigured,
  defaultTone = "short",
}: DraftEditorProps) {
  const [toEmail, setToEmail] = useState(
    initialDraft.toEmail ?? recipientEmail ?? ""
  );
  const [subject, setSubject] = useState(initialDraft.subject);
  const [body, setBody] = useState(initialDraft.body);
  const [status, setStatus] = useState(initialDraft.status);
  const [sentAt, setSentAt] = useState<string | null>(
    initialDraft.sentAt ?? null
  );
  const [tone, setTone] = useState<DraftTone>(
    initialDraft.tone ?? defaultTone
  );
  const [engine, setEngine] = useState<DraftEngine>(
    initialDraft.engine ?? "template"
  );
  const [seed, setSeed] = useState<number>(initialDraft.seed ?? 0);
  const [generatedSubject, setGeneratedSubject] = useState<string>(
    initialDraft.generatedSubject ?? initialDraft.subject
  );
  const [generatedBody, setGeneratedBody] = useState<string>(
    initialDraft.generatedBody ?? initialDraft.body
  );
  const [generatedSentences, setGeneratedSentences] = useState<
    DraftSentence[] | undefined
  >(initialDraft.generatedSentences);

  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [isEmailConfigured, setIsEmailConfigured] = useState(emailConfigured);
  const [savedSnapshot, setSavedSnapshot] = useState({
    toEmail: initialDraft.toEmail ?? recipientEmail ?? "",
    subject: initialDraft.subject,
    body: initialDraft.body,
  });
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<DrawerMode>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const didAutoGenerateRef = useRef(false);

  const factCheck = useMemo(
    () =>
      factCheckDraft({
        body,
        allowedFacts,
        generatedSentences,
      }),
    [body, allowedFacts, generatedSentences]
  );

  const bodyDiff = useMemo(
    () => diffWords(generatedBody, body),
    [generatedBody, body]
  );
  const subjectChanged =
    generatedSubject.trim().length > 0 && generatedSubject !== subject;
  const hasAnyDiff = bodyDiff.hasChanges || subjectChanged;

  const mailtoHref = useMemo(() => {
    const activeRecipient = toEmail.trim() || recipientEmail || "";
    const recipient = activeRecipient
      ? encodeURIComponent(activeRecipient)
      : "";
    const params = new URLSearchParams({
      subject,
      body,
    });
    // URLSearchParams encodes spaces as '+'; mailto expects '%20'
    const encodedParams = params.toString().replace(/\+/g, "%20");
    return `mailto:${recipient}?${encodedParams}`;
  }, [toEmail, recipientEmail, subject, body]);

  useEffect(() => {
    let cancelled = false;
    async function syncEmailStatus() {
      try {
        const res = await fetch("/api/email/status");
        if (!res.ok) return;
        const data = (await res.json()) as { configured?: boolean };
        if (!cancelled && typeof data.configured === "boolean") {
          setIsEmailConfigured(data.configured);
        }
      } catch {
        // Keep initial server-provided email configuration state
      }
    }
    void syncEmailStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeDrawer) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActiveDrawer(null);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeDrawer]);

  async function runGenerate(nextTone: DraftTone, nextSeed: number) {
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/drafts/${initialDraft.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tone: nextTone, seed: nextSeed, save: true }),
      });
      const data = (await res.json()) as {
        subject?: string;
        body?: string;
        tone?: DraftTone;
        seed?: number;
        engine?: DraftEngine;
        llmFallback?: boolean;
        sentences?: DraftSentence[];
        error?: { message?: string };
      };
      if (!res.ok || data.subject === undefined || data.body === undefined) {
        setError(
          data.error?.message ??
            "Could not regenerate draft right now. Your edits are still safe."
        );
        return;
      }
      setSubject(data.subject);
      setBody(data.body);
      setTone(data.tone ?? nextTone);
      setSeed(data.seed ?? nextSeed);
      setEngine(data.engine ?? "template");
      setGeneratedSubject(data.subject);
      setGeneratedBody(data.body);
      setGeneratedSentences(data.sentences);
      setSavedSnapshot({
        toEmail: toEmail.trim(),
        subject: data.subject,
        body: data.body,
      });
      if (data.llmFallback) {
        setNotice(
          "AI engines could not be reached, so the deterministic template was used."
        );
      }
    } catch {
      setError(
        "Could not regenerate draft right now. Your edits are still safe."
      );
    } finally {
      setGenerating(false);
    }
  }

  useEffect(() => {
    if (
      !didAutoGenerateRef.current &&
      initialDraft.body.trim() === "" &&
      initialDraft.subject.trim() === ""
    ) {
      didAutoGenerateRef.current = true;
      void runGenerate(initialDraft.tone ?? defaultTone, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraft.id]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(`/api/drafts/${initialDraft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toEmail: toEmail.trim() || null,
          subject,
          body,
          tone,
        }),
      });
      const data = (await res.json()) as {
        draft?: Draft;
        error?: { message?: string };
      };
      if (!res.ok || !data.draft) {
        setError(data.error?.message ?? "Could not save draft.");
        return;
      }
      setToEmail(data.draft.toEmail ?? "");
      setSubject(data.draft.subject);
      setBody(data.draft.body);
      setStatus(data.draft.status);
      setSentAt(data.draft.sentAt ?? null);
      setSavedSnapshot({
        toEmail: data.draft.toEmail ?? "",
        subject: data.draft.subject,
        body: data.draft.body,
      });
      setNotice("Draft saved.");
    } catch {
      setError("Could not save draft.");
    } finally {
      setSaving(false);
    }
  }

  const hasSessionEmail = Boolean(sessionEmail && sessionEmail.trim().length > 0);
  const alreadySent = status === "sent" || status === "replied";
  const sendDisabled =
    sending ||
    saving ||
    generating ||
    alreadySent ||
    !isEmailConfigured ||
    !hasSessionEmail;

  async function handleSendTest() {
    if (sendDisabled) return;

    if (!subject.trim() || !body.trim()) {
      setError("Add a subject and body before sending a test email.");
      return;
    }

    setSending(true);
    setNotice(null);
    setError(null);

    try {
      const normalizedTo = toEmail.trim();
      const hasUnsavedChanges =
        normalizedTo !== savedSnapshot.toEmail.trim() ||
        subject !== savedSnapshot.subject ||
        body !== savedSnapshot.body;

      if (hasUnsavedChanges) {
        const patchRes = await fetch(`/api/drafts/${initialDraft.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            toEmail: normalizedTo || null,
            subject,
            body,
            tone,
          }),
        });
        const patchData = (await patchRes.json()) as {
          draft?: Draft;
          error?: { message?: string };
        };
        if (!patchRes.ok || !patchData.draft) {
          setError(
            patchData.error?.message ??
              "Could not save your latest edits before sending."
          );
          return;
        }
        setSavedSnapshot({
          toEmail: patchData.draft.toEmail ?? "",
          subject: patchData.draft.subject,
          body: patchData.draft.body,
        });
      }

      const res = await fetch(`/api/drafts/${initialDraft.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        id?: string;
        sentAt?: string | null;
        error?: { code?: string; message?: string };
      };

      if (!res.ok || !data.id) {
        if (res.status === 429) {
          setError(
            data.error?.message ??
              "Too many test sends. Please wait a moment and try again."
          );
        } else if (res.status === 403) {
          setError("Test sends are restricted to your own signed-in email.");
        } else if (res.status === 503) {
          setIsEmailConfigured(false);
          setError("Sending is not set up on this server.");
        } else if (res.status === 409) {
          setStatus("sent");
          setError("This draft has already been sent.");
        } else if (res.status === 400) {
          setError(
            data.error?.message ??
              "Add a subject and body before sending a test email."
          );
        } else {
          setError(
            "Could not send test email right now. Please try again later."
          );
        }
        return;
      }

      setStatus("sent");
      setSentAt(data.sentAt ?? new Date().toISOString());
      setNotice("Sent to your email");
    } catch {
      setError("Could not send test email right now. Please try again later.");
    } finally {
      setSending(false);
    }
  }

  async function handleCopy() {
    const fullEmail = subject.trim()
      ? `Subject: ${subject}\n\n${body}`
      : body;
    try {
      await navigator.clipboard.writeText(fullEmail);
      setCopied(true);
      setNotice("Copied subject and body to clipboard.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Clipboard permission denied. Select and copy the text manually.");
    }
  }

  const previewVisible = showPreview || factCheck.unsupportedCount > 0;

  return (
    <div
      className={`grid gap-6 ${
        activeDrawer ? "lg:grid-cols-[minmax(0,1fr)_22rem]" : "grid-cols-1"
      }`}
    >
      {/* Left: Subject + Body Editor */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="clay-card min-w-0 space-y-5 p-5 sm:p-8"
      >
        {/* Top Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Draft tone"
              className="clay-inset inline-flex items-center gap-1 p-1"
            >
              {TONE_OPTIONS.map((option) => {
                const selected = tone === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={generating}
                    aria-pressed={selected}
                    title={option.hint}
                    onClick={() => void runGenerate(option.id, 0)}
                    className={`clay-focus cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected
                        ? "clay-chip-lilac"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void runGenerate(tone, seed + 1)}
              className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowsClockwise
                size={14}
                weight="bold"
                aria-hidden="true"
                className={generating ? "animate-spin" : ""}
              />
              <span>{generating ? "Generating..." : "Regenerate"}</span>
            </button>

            <span
              className="clay-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
              title="Draft generation engine"
            >
              {engine === "gemini" ? (
                <Sparkle size={13} weight="bold" aria-hidden="true" />
              ) : engine === "meta" ? (
                <Feather size={13} weight="bold" aria-hidden="true" />
              ) : (
                <Cpu size={13} weight="bold" aria-hidden="true" />
              )}
              <span>
                {engine === "gemini"
                  ? "Gemini"
                  : engine === "meta"
                    ? "Meta Muse"
                    : "Template"}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={activeDrawer === "factcheck"}
              onClick={() =>
                setActiveDrawer((prev) =>
                  prev === "factcheck" ? null : "factcheck"
                )
              }
              className={`${
                factCheck.allBacked ? "clay-chip-sage" : "clay-chip-peach"
              } clay-focus inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold`}
            >
              {factCheck.allBacked ? (
                <CheckCircle size={14} weight="bold" aria-hidden="true" />
              ) : (
                <Warning size={14} weight="bold" aria-hidden="true" />
              )}
              <span>{factCheck.pillLabel}</span>
            </button>

            <button
              type="button"
              aria-expanded={activeDrawer === "changes"}
              onClick={() =>
                setActiveDrawer((prev) =>
                  prev === "changes" ? null : "changes"
                )
              }
              className={`${
                activeDrawer === "changes"
                  ? "clay-chip-sky"
                  : "clay-btn-secondary"
              } clay-focus inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold`}
            >
              <GitDiff size={14} weight="bold" aria-hidden="true" />
              <span>Changes</span>
              {hasAnyDiff ? (
                <span className="clay-pill px-1.5 py-0.5 text-[10px]">
                  +{bodyDiff.addedWords}
                  {bodyDiff.removedWords > 0
                    ? ` / -${bodyDiff.removedWords}`
                    : ""}
                </span>
              ) : null}
            </button>

            <span className="clay-pill px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              {status}
            </span>
          </div>
        </div>

        {/* Calm Feedback Banners */}
        {error ? (
          <div
            role="alert"
            className="clay-card-soft flex items-center gap-2 px-4 py-3 text-xs text-[var(--text-primary)]"
          >
            <WarningCircle size={16} weight="bold" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {notice ? (
          <div
            role="status"
            aria-live="polite"
            className="clay-chip-sage flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium"
          >
            <CheckCircle size={15} weight="bold" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        ) : null}

        {/* To */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="draft-to"
              className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
            >
              To
            </label>
            <EmailConfidenceBadge
              personId={personId}
              draftId={initialDraft.id}
              selectedEmail={toEmail.trim() || null}
              onSelectEmail={(addr) => {
                setToEmail(addr);
                setError(null);
                setNotice(`Selected ${addr} for this draft.`);
              }}
              autoLoad
              align="right"
            />
          </div>
          <input
            id="draft-to"
            type="email"
            value={toEmail}
            onChange={(e) => setToEmail(e.target.value)}
            placeholder="Pick a pattern guess above or paste recipient email..."
            className="clay-inset clay-focus w-full px-4 py-2.5 font-mono text-sm text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)]"
          />
        </div>

        {/* Subject */}
        <div className="space-y-2">
          <label
            htmlFor="draft-subject"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
          >
            Subject
          </label>
          <input
            id="draft-subject"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Short, specific subject line..."
            className="clay-inset clay-focus w-full px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </div>

        {/* Body */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="draft-body"
              className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
            >
              Body
            </label>
            <button
              type="button"
              aria-expanded={previewVisible}
              onClick={() => setShowPreview((prev) => !prev)}
              className="clay-focus inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Eye size={13} weight="bold" aria-hidden="true" />
              <span>{previewVisible ? "Hide check preview" : "Preview"}</span>
            </button>
          </div>
          <textarea
            id="draft-body"
            rows={9}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write a concise cold note referencing your grounded overlap..."
            className="clay-inset clay-focus w-full resize-y px-4 py-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </div>

        {/* Annotated Editor Preview (auto-shown when any sentence needs a source) */}
        {previewVisible && factCheck.sentences.length > 0 ? (
          <div
            aria-label="Editor fact-check preview"
            className="clay-card-soft space-y-2.5 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Editor preview
              </p>
              <span className="text-xs text-[var(--text-secondary)]">
                {factCheck.unsupportedCount > 0
                  ? "Underlined sentences need a source in your profile or public info."
                  : "Every sentence checks out."}
              </span>
            </div>
            <div className="space-y-2 text-sm leading-relaxed">
              {factCheck.sentences.map((sentence, idx) => {
                if (sentence.status === "unsupported") {
                  return (
                    <div
                      key={`${idx}-${sentence.text.slice(0, 20)}`}
                      className="clay-inset space-y-1.5 px-3 py-2"
                    >
                      <p className="underline decoration-2 underline-offset-4">
                        {sentence.text}
                      </p>
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pastel-peach-ink)]">
                        <Warning size={13} weight="bold" aria-hidden="true" />
                        <span>
                          Needs source:{" "}
                          {sentence.offendingPhrases.join(", ") || "unverified claim"}
                        </span>
                      </p>
                    </div>
                  );
                }
                return (
                  <p
                    key={`${idx}-${sentence.text.slice(0, 20)}`}
                    className="text-[var(--text-primary)]"
                  >
                    {sentence.text}
                  </p>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Action Row: Single Primary Action "Save" + Send test to me + Copy + Mailto */}
        <div className="space-y-2 border-t border-[var(--border-clay)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold"
              >
                {copied ? (
                  <Check size={14} weight="bold" aria-hidden="true" />
                ) : (
                  <Copy size={14} weight="bold" aria-hidden="true" />
                )}
                <span>{copied ? "Copied" : "Copy email"}</span>
              </button>

              <a
                href={mailtoHref}
                className="clay-btn-secondary clay-focus inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold"
              >
                <EnvelopeOpen size={14} weight="bold" aria-hidden="true" />
                <span>Open in mail app</span>
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sendDisabled}
                aria-describedby="send-test-reason"
                onClick={() => void handleSendTest()}
                className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PaperPlaneTilt size={14} weight="bold" aria-hidden="true" />
                <span>
                  {sending
                    ? "Sending..."
                    : alreadySent
                      ? "Already sent"
                      : "Send test to me"}
                </span>
              </button>

              <button
                type="submit"
                disabled={saving || generating || sending}
                className="clay-btn-primary clay-focus inline-flex cursor-pointer items-center gap-2 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FloppyDisk size={16} weight="bold" aria-hidden="true" />
                <span>{saving ? "Saving..." : "Save"}</span>
              </button>
            </div>
          </div>

          <div
            id="send-test-reason"
            className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]"
          >
            {alreadySent ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                <span>
                  {sentAt
                    ? `Already sent (${formatSentTimestamp(sentAt)}).`
                    : "Already sent."}
                </span>
                <Link
                  href="/track"
                  className="clay-focus font-semibold text-[var(--text-primary)] underline-offset-2 hover:underline"
                >
                  View on Board
                </Link>
              </span>
            ) : !isEmailConfigured ? (
              <span>Sending is not set up on this server.</span>
            ) : !hasSessionEmail ? (
              <span>
                Add an email to your signed-in account to send a test email.
              </span>
            ) : (
              <span>
                Sends only to {sessionEmail} and moves this draft to Sent.
              </span>
            )}
          </div>
        </div>
      </form>

      {/* Right Drawer (Progressive Disclosure): Fact-check OR Changes */}
      {activeDrawer === "factcheck" ? (
        <aside
          aria-label="Fact-check details"
          className="clay-card h-fit space-y-4 p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold">Fact-check</h2>
              <p className="text-xs text-[var(--text-muted)]">
                {factCheck.supportedCount} supported ·{" "}
                {factCheck.neutralCount} neutral ·{" "}
                {factCheck.unsupportedCount} unsupported
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label="Close fact-check drawer"
              className="clay-btn-secondary clay-focus inline-flex h-8 w-8 cursor-pointer items-center justify-center"
            >
              <X size={14} weight="bold" aria-hidden="true" />
            </button>
          </div>

          {factCheck.sentences.length === 0 ? (
            <p className="clay-inset px-3.5 py-3 text-xs text-[var(--text-muted)]">
              Write or generate a draft to inspect sentence backing.
            </p>
          ) : (
            <ul className="space-y-3">
              {factCheck.sentences.map((item, idx) => (
                <li
                  key={`${idx}-${item.text.slice(0, 18)}`}
                  className="clay-card-soft space-y-2 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`${
                        item.status === "supported"
                          ? "clay-chip-sage"
                          : item.status === "unsupported"
                            ? "clay-chip-peach"
                            : "clay-pill text-[var(--text-secondary)]"
                      } inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold`}
                    >
                      {item.status === "supported" ? (
                        <CheckCircle
                          size={12}
                          weight="bold"
                          aria-hidden="true"
                        />
                      ) : item.status === "unsupported" ? (
                        <Warning size={12} weight="bold" aria-hidden="true" />
                      ) : (
                        <MinusCircle
                          size={12}
                          weight="bold"
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        {item.status === "supported"
                          ? "Supported"
                          : item.status === "unsupported"
                            ? "Unsupported"
                            : "Neutral"}
                      </span>
                    </span>
                  </div>

                  <p
                    className={`leading-relaxed text-[var(--text-primary)] ${
                      item.status === "unsupported"
                        ? "underline decoration-2 underline-offset-4"
                        : ""
                    }`}
                  >
                    {item.text}
                  </p>

                  {item.status === "unsupported" ? (
                    <p className="font-medium text-[var(--pastel-peach-ink)]">
                      {item.reason}
                    </p>
                  ) : item.facts.length > 0 ? (
                    <ul className="space-y-1 border-t border-[var(--border-clay)] pt-2">
                      {item.facts.map((fact) => (
                        <li
                          key={fact.id}
                          className="text-[11px] text-[var(--text-secondary)]"
                        >
                          <span className="font-semibold text-[var(--text-primary)]">
                            {fact.source}:
                          </span>{" "}
                          {fact.text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {item.reason}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </aside>
      ) : null}

      {activeDrawer === "changes" ? (
        <aside
          aria-label="Draft changes diff"
          className="clay-card h-fit space-y-4 p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold">Changes</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Word diff from last generated version
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label="Close changes drawer"
              className="clay-btn-secondary clay-focus inline-flex h-8 w-8 cursor-pointer items-center justify-center"
            >
              <X size={14} weight="bold" aria-hidden="true" />
            </button>
          </div>

          {!hasAnyDiff ? (
            <p className="clay-inset px-3.5 py-3 text-xs text-[var(--text-muted)]">
              No edits since the last generated draft. Edit the subject or body
              to see word-level changes.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              {subjectChanged ? (
                <div className="clay-card-soft space-y-1.5 p-3">
                  <p className="font-semibold text-[var(--text-muted)]">
                    Subject edited
                  </p>
                  <p className="line-through text-[var(--text-muted)]">
                    {generatedSubject}
                  </p>
                  <p className="font-medium text-[var(--text-primary)]">
                    {subject}
                  </p>
                </div>
              ) : null}

              <div className="clay-inset space-y-2 p-3.5 leading-relaxed">
                <p className="whitespace-pre-wrap break-words text-sm text-[var(--text-primary)]">
                  {bodyDiff.segments.map((seg, idx) => {
                    if (seg.type === "added") {
                      return (
                        <ins
                          key={idx}
                          className="clay-chip-sage mx-0.5 rounded-md px-1 py-0.5 font-medium no-underline"
                        >
                          {seg.text}
                        </ins>
                      );
                    }
                    if (seg.type === "removed") {
                      return (
                        <del
                          key={idx}
                          className="clay-chip-peach mx-0.5 rounded-md px-1 py-0.5 line-through"
                        >
                          {seg.text}
                        </del>
                      );
                    }
                    return <span key={idx}>{seg.text}</span>;
                  })}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                <span className="clay-chip-sage px-2 py-0.5 font-semibold">
                  +{bodyDiff.addedWords} added
                </span>
                <span className="clay-chip-peach px-2 py-0.5 font-semibold">
                  -{bodyDiff.removedWords} removed
                </span>
              </div>
            </div>
          )}
        </aside>
      ) : null}
    </div>
  );
}
