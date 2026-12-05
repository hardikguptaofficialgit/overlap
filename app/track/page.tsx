import { CheckSquareOffset, Clock, Intersect } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";

async function TrackContent() {
  await connection();
  const user = await requireUser("/track");
  const store = getStore();
  const [drafts, events, people] = await Promise.all([
    store.listDrafts(user.id),
    store.listOutreachEvents(user.id),
    store.listPeople(),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));

  const rows = [
    ...events.map((event) => {
      const record = peopleMap.get(event.personId);
      return {
        id: `evt-${event.id}`,
        personId: event.personId,
        personName: record?.person.name ?? event.personId,
        companyName: record?.company.name ?? event.companyId,
        role: record?.person.role ?? "",
        status: event.status,
        updatedAt: event.occurredAt,
        href: event.draftId ? `/emails/${event.draftId}` : `/people/${event.personId}`,
      };
    }),
    ...drafts
      .filter((draft) => !events.some((event) => event.draftId === draft.id))
      .map((draft) => {
        const record = peopleMap.get(draft.personId);
        return {
          id: `draft-${draft.id}`,
          personId: draft.personId,
          personName: record?.person.name ?? draft.personId,
          companyName: record?.company.name ?? draft.companyId,
          role: record?.person.role ?? "",
          status: draft.status,
          updatedAt: draft.updatedAt,
          href: `/emails/${draft.id}`,
        };
      }),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  if (rows.length === 0) {
    return (
      <section className="clay-card space-y-4 p-8 text-center sm:p-10">
        <span className="clay-chip-lilac mx-auto inline-flex h-11 w-11 items-center justify-center">
          <CheckSquareOffset size={22} weight="duotone" aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">
            No outreach activity yet
          </h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Start a draft from your ranked matches to track it here.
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
    <section className="clay-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border-clay)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              <th className="px-6 py-4">Founder</th>
              <th className="px-6 py-4">Company</th>
              <th className="px-6 py-4">Role</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4 text-right">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-clay)]">
            {rows.map((item) => (
              <tr
                key={item.id}
                className="transition-colors hover:bg-[var(--bg-surface-soft)]"
              >
                <td className="px-6 py-4 font-semibold">
                  <Link href={item.href} className="clay-focus hover:underline">
                    {item.personName}
                  </Link>
                </td>
                <td className="px-6 py-4">{item.companyName}</td>
                <td className="px-6 py-4 text-[var(--text-secondary)]">
                  {item.role}
                </td>
                <td className="px-6 py-4">
                  <span className="clay-chip-lilac inline-flex items-center px-3 py-1 text-xs font-semibold uppercase tracking-wide">
                    {item.status}
                  </span>
                </td>
                <td className="px-6 py-4 text-right text-xs text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Clock size={13} aria-hidden="true" />
                    <span>{item.updatedAt.slice(0, 10)}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function TrackPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <CheckSquareOffset size={14} weight="bold" aria-hidden="true" />
          <span>Board</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">Board</h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
          Simple outreach list across your drafts and follow-ups.
        </p>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={3} label="Loading outreach board..." />}
      >
        <TrackContent />
      </Suspense>
    </div>
  );
}
