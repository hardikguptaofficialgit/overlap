import {
  ArrowUpRight,
  Buildings,
  MapPin,
  Users,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { PLACEHOLDER_PEOPLE } from "@/lib/placeholders";

export default function PeoplePage() {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
            <Users size={14} weight="bold" aria-hidden="true" />
            <span>Ranked Founders</span>
          </span>
          <h1 className="text-3xl font-semibold tracking-tight">People</h1>
          <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
            Founders and early leaders ordered by shared technical and domain
            overlap. Static M1 sample rows.
          </p>
        </div>

        <Link
          href="/emails"
          className="clay-btn-secondary clay-focus inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
        >
          <span>Review drafts</span>
          <ArrowUpRight size={16} weight="bold" aria-hidden="true" />
        </Link>
      </header>

      <section className="clay-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-clay)] text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <th className="px-6 py-4">Name</th>
                <th className="px-6 py-4">Role</th>
                <th className="px-6 py-4">Company</th>
                <th className="px-6 py-4">Overlap reason</th>
                <th className="px-6 py-4 text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-clay)]">
              {PLACEHOLDER_PEOPLE.map((person, index) => (
                <tr
                  key={person.id}
                  className="transition-colors hover:bg-[var(--bg-surface-soft)]"
                >
                  <td className="px-6 py-4 font-semibold">
                    <div className="flex items-center gap-3">
                      <span className="clay-chip-lilac inline-flex h-7 w-7 shrink-0 items-center justify-center text-xs font-semibold">
                        {index + 1}
                      </span>
                      <span>{person.name}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-[var(--text-secondary)]">
                    {person.role}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Buildings size={14} weight="duotone" aria-hidden="true" />
                        <span>{person.company}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                        <MapPin size={12} aria-hidden="true" />
                        <span>
                          {person.city} · {person.stage}
                        </span>
                      </span>
                    </div>
                  </td>
                  <td className="max-w-xs px-6 py-4 text-[var(--text-secondary)]">
                    {person.reason}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <Link
                      href={`/people/${person.id}`}
                      className="clay-btn-secondary clay-focus inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold"
                    >
                      <span>View</span>
                      <ArrowUpRight size={14} weight="bold" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
