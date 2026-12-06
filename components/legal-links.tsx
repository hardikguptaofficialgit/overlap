import Link from "next/link";

interface LegalLinksProps {
  className?: string;
}

/** Shared footer links to public Privacy and Terms pages. */
export function LegalLinks({ className = "" }: LegalLinksProps) {
  return (
    <nav
      aria-label="Legal"
      className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-[var(--text-secondary)] ${className}`}
    >
      <Link
        href="/privacy"
        className="clay-focus inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2.5 underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
      >
        Privacy
      </Link>
      <span aria-hidden="true">·</span>
      <Link
        href="/terms"
        className="clay-focus inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2.5 underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
      >
        Terms
      </Link>
    </nav>
  );
}
