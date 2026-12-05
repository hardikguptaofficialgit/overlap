import {
  ArrowRight,
  EnvelopeSimple,
  Intersect,
  User,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";

async function DraftsListContent() {
  await connection();
  const user = await requireUser("/emails");
  const store = getStore();
  const [drafts, people] = await Promise.all([
    store.listDrafts(user.id),
    store.listPeople(),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const sorted = [...drafts].sort((a, b) =>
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
            Pick a matched founder and click Draft email to start writing a
            note grounded in your overlap.
          </p>
        </div>
        <div className="pt-2">
          <Link
            href="/matches"
            className="clay-btn-primary clay-focus inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold"
          >
            <Intersect size={16} weight="bold" aria-hidden="true" />
            <span>Go to Matches</span>
          </Link>
        </div>
      </section>
    );
  }

  return (
    <ul className="space-y-3">
      {sorted.map((draft) => {
        const record = peopleMap.get(draft.personId);
        return (
          <li key={draft.id}>
            <Link
              href={`/emails/${draft.id}`}
              className="clay-card clay-focus flex flex-col justify-between gap-4 p-5 transition-transform hover:-translate-y-0.5 sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="clay-chip-lilac inline-flex h-9 w-9 shrink-0 items-center justify-center">
                  <User size={18} weight="duotone" aria-hidden="true" />
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">
                      {record?.person.name ?? draft.personId}
                    </p>
                    <span className="clay-pill px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      {draft.status}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {record
                      ? `${record.person.role} @ ${record.company.name}`
                      : draft.companyId}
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
  );
}

export default function EmailsPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <EnvelopeSimple size={14} weight="bold" aria-hidden="true" />
          <span>Drafts</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">Drafts</h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
          Your cold-email drafts, saved per founder.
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
