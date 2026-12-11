import {
  ArrowRight,
  CheckCircle,
  EnvelopeSimple,
  Intersect,
  User,
  Warning,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { factCheckDraft } from "@/lib/draft/factcheck";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { filterActiveDrafts } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";
import type { DraftTone } from "@/lib/types";

export const metadata: Metadata = {
  title: "Drafts",
  description: "Grounded cold-email drafts saved per founder.",
};

const TONE_LABELS: Record<DraftTone, string> = {
  short: "Short",
  warm: "Warm",
  bold: "Bold",
};

function formatLastEdited(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

async function DraftsListContent() {
  await connection();
  const user = await requireUser("/emails");
  const store = getStore();
  const [drafts, people, profile, allFacts] = await Promise.all([
    store.listDrafts(user.id),
    store.listPeople(),
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const sorted = filterActiveDrafts(drafts, peopleMap).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );

  if (sorted.length === 0) {
    return (
      <section className="clay-card space-y-4 p-8 text-center sm:p-10">
        <span className="clay-chip-lilac mx-auto inline-flex h-11 w-11 items-center justify-center">
          <EnvelopeSimple size={22} weight="duotone" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">No drafts yet</h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Pick someone from Matches to generate a grounded cold email in
            Short, Warm, or Bold tone.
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--text-muted)]">
          {sorted.length} {sorted.length === 1 ? "draft" : "drafts"}
        </p>
        <Link
          href="/emails/triage"
          className="clay-btn-secondary clay-focus inline-flex min-h-10 items-center gap-1.5 px-4 py-2 text-xs font-semibold"
        >
          <span>Triage drafts</span>
          <ArrowRight size={13} weight="bold" aria-hidden="true" />
        </Link>
      </div>
      <ul className="space-y-3">
      {sorted.map((draft) => {
        const record = peopleMap.get(draft.personId);
        const toneLabel = TONE_LABELS[draft.tone ?? "short"];
        const hasBody = draft.body.trim().length > 0;
        const factCheck =
          hasBody && record
            ? factCheckDraft({
                body: draft.body,
                allowedFacts: buildAllowedFacts({
                  profile,
                  facts: allFacts,
                  person: record.person,
                  company: record.company,
                }),
                generatedSentences: draft.generatedSentences,
              })
            : null;

        return (
          <li key={draft.id}>
            <Link
              href={`/emails/${draft.id}`}
              className="clay-card clay-focus flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="clay-chip-lilac inline-flex h-9 w-9 shrink-0 items-center justify-center">
                  <User size={18} weight="duotone" aria-hidden="true" />
                </span>
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">
                      {record?.person.name ?? draft.personId}
                    </p>
                    <span className="clay-chip-sky px-2.5 py-0.5 text-[11px] font-semibold">
                      {toneLabel}
                    </span>
                    <span className="clay-pill px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      {draft.status}
                    </span>
                    {factCheck ? (
                      <span
                        className={`${
                          factCheck.allBacked
                            ? "clay-chip-sage"
                            : "clay-chip-peach"
                        } inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold`}
                      >
                        {factCheck.allBacked ? (
                          <CheckCircle
                            size={12}
                            weight="bold"
                            aria-hidden="true"
                          />
                        ) : (
                          <Warning
                            size={12}
                            weight="bold"
                            aria-hidden="true"
                          />
                        )}
                        <span>{factCheck.pillLabel}</span>
                      </span>
                    ) : (
                      <span className="clay-pill px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                        Empty draft
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {record
                      ? `${record.person.role} @ ${record.company.name}`
                      : draft.companyId}{" "}
                    · Edited {formatLastEdited(draft.updatedAt)}
                  </p>
                  <p className="truncate text-sm text-[var(--text-primary)]">
                    {draft.subject.trim() || "Untitled draft"}
                  </p>
                </div>
              </div>

              <span className="clay-btn-secondary inline-flex shrink-0 items-center gap-1.5 self-end px-4 py-2 text-xs font-semibold sm:self-center">
                <span>Open draft</span>
                <ArrowRight size={13} weight="bold" aria-hidden="true" />
              </span>
            </Link>
          </li>
        );
      })}
      </ul>
    </div>
  );
}

export default function EmailsPage() {
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Drafts</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Cold-email drafts grounded in your facts and saved per founder.
        </p>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={3} label="Loading drafts..." />}
      >
        <DraftsListContent />
      </Suspense>
    </div>
  );
}
