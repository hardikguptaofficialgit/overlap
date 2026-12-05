"use client";

import { CheckCircle, FloppyDisk, WarningCircle } from "@phosphor-icons/react";
import { useState } from "react";
import type { Draft } from "@/lib/types";

interface DraftEditorProps {
  initialDraft: Draft;
}

/** Editable subject and body form for a user-owned cold email draft stub. */
export function DraftEditor({ initialDraft }: DraftEditorProps) {
  const [subject, setSubject] = useState(initialDraft.subject);
  const [body, setBody] = useState(initialDraft.body);
  const [status, setStatus] = useState(initialDraft.status);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(null);
    setError(null);
    try {
      const res = await fetch(`/api/drafts/${initialDraft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, body }),
      });
      const data = (await res.json()) as {
        draft?: Draft;
        error?: { message?: string };
      };
      if (!res.ok || !data.draft) {
        setError(data.error?.message ?? "Could not save draft.");
        return;
      }
      setSubject(data.draft.subject);
      setBody(data.draft.body);
      setStatus(data.draft.status);
      setSavedNotice("Draft saved.");
    } catch {
      setError("Could not save draft.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="clay-card space-y-5 p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">Email draft</h2>
        <span className="clay-pill px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          {status}
        </span>
      </div>

      {error ? (
        <div
          role="alert"
          className="clay-card-soft flex items-center gap-2 px-4 py-3 text-xs text-[var(--text-primary)]"
        >
          <WarningCircle size={16} weight="bold" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {savedNotice ? (
        <div
          role="status"
          aria-live="polite"
          className="clay-chip-sage flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium"
        >
          <CheckCircle size={15} weight="bold" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      ) : null}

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

      <div className="space-y-2">
        <label
          htmlFor="draft-body"
          className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
        >
          Body
        </label>
        <textarea
          id="draft-body"
          rows={9}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a concise cold note referencing your real overlap..."
          className="clay-inset clay-focus w-full resize-y px-4 py-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[var(--text-muted)]">
          Saved locally to your account.
        </p>
        <button
          type="submit"
          disabled={saving}
          className="clay-btn-primary clay-focus inline-flex cursor-pointer items-center gap-2 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FloppyDisk size={16} weight="bold" aria-hidden="true" />
          <span>{saving ? "Saving..." : "Save draft"}</span>
        </button>
      </div>
    </form>
  );
}
