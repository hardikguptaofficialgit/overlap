import {
  EnvelopeSimple,
  PaperPlaneTilt,
  User,
} from "@phosphor-icons/react/ssr";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { PLACEHOLDER_DRAFT } from "@/lib/placeholders";

async function EmailsContent() {
  await requireUser("/emails");

  return (
    <section className="clay-card space-y-5 p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-clay)] pb-4">
        <div className="flex items-center gap-2.5">
          <span className="clay-chip-lilac inline-flex h-9 w-9 items-center justify-center">
            <User size={18} weight="duotone" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold">
              {PLACEHOLDER_DRAFT.recipientName}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {PLACEHOLDER_DRAFT.recipientRole} · {PLACEHOLDER_DRAFT.company}
            </p>
          </div>
        </div>

        <span className="clay-pill px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">
          Draft placeholder
        </span>
      </div>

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
          readOnly
          defaultValue={PLACEHOLDER_DRAFT.subject}
          className="clay-inset clay-focus w-full px-4 py-2.5 text-sm font-medium"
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
          readOnly
          defaultValue={PLACEHOLDER_DRAFT.body}
          className="clay-inset clay-focus w-full resize-none px-4 py-3 text-sm leading-relaxed"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[var(--text-muted)]">
          Email delivery is locked to your signed-in address until live sending
          is enabled in Milestone 5.
        </p>
        <span className="clay-pill inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]">
          <PaperPlaneTilt size={15} weight="bold" aria-hidden="true" />
          <span>Preview only</span>
        </span>
      </div>
    </section>
  );
}

export default function EmailsPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <EnvelopeSimple size={14} weight="bold" aria-hidden="true" />
          <span>Review &amp; Send</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">Emails</h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
          Review generated cold-email drafts before anything goes out. Draft
          generation arrives in Milestone 5.
        </p>
      </header>

      <Suspense
        fallback={
          <div className="clay-card p-8 text-sm text-[var(--text-secondary)]">
            Loading drafts...
          </div>
        }
      >
        <EmailsContent />
      </Suspense>
    </div>
  );
}
