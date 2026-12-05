import { CheckSquareOffset, Clock } from "@phosphor-icons/react/ssr";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { PLACEHOLDER_TRACK_ITEMS } from "@/lib/placeholders";

const STATUS_CHIP_CLASS = {
  Drafted: "clay-pill text-[var(--text-secondary)]",
  Scheduled: "clay-chip-lilac",
  Replied: "clay-chip-sage",
} as const;

async function TrackContent() {
  await requireUser("/track");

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
            {PLACEHOLDER_TRACK_ITEMS.map((item) => (
              <tr
                key={item.id}
                className="transition-colors hover:bg-[var(--bg-surface-soft)]"
              >
                <td className="px-6 py-4 font-semibold">{item.person}</td>
                <td className="px-6 py-4">{item.company}</td>
                <td className="px-6 py-4 text-[var(--text-secondary)]">
                  {item.role}
                </td>
                <td className="px-6 py-4">
                  <span
                    className={`inline-flex items-center px-3 py-1 text-xs font-semibold ${STATUS_CHIP_CLASS[item.status]}`}
                  >
                    {item.status}
                  </span>
                </td>
                <td className="px-6 py-4 text-right text-xs text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Clock size={13} aria-hidden="true" />
                    <span>{item.updatedAt}</span>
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
          <span>Outreach Tracker</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">Track</h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
          Keep tabs on drafted notes, scheduled outreach, and replies across
          startups.
        </p>
      </header>

      <Suspense
        fallback={
          <div className="clay-card p-8 text-sm text-[var(--text-secondary)]">
            Loading outreach tracker...
          </div>
        }
      >
        <TrackContent />
      </Suspense>
    </div>
  );
}
