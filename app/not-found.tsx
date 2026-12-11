import { ArrowLeft, Compass } from "@phosphor-icons/react/ssr";
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-8">
      <section className="clay-card space-y-5 p-7 sm:p-8">
        <div className="clay-chip-lilac inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold">
          <Compass size={15} weight="bold" aria-hidden="true" />
          <span>404 · Page not found</span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            We could not find that page
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            The link may be outdated or the startup record does not exist in the
            current dataset.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold"
          >
            <ArrowLeft size={16} weight="bold" aria-hidden="true" />
            <span>Go home</span>
          </Link>

          <Link
            href="/people"
            className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-sm font-medium"
          >
            <span>Browse founders</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
