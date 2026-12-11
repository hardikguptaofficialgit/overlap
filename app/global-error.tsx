"use client";

import { ArrowClockwise, House, WarningCircle } from "@phosphor-icons/react";
import { useEffect } from "react";

export default function RootGlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--bg-page,#fbfbfa)] text-[var(--text-primary,#111111)] font-sans antialiased">
        <main className="mx-auto max-w-lg px-4 py-16">
          <section className="clay-card space-y-5 p-7 sm:p-8">
            <div className="clay-chip-peach inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold">
              <WarningCircle size={15} weight="bold" aria-hidden="true" />
              <span>500 · Unexpected error</span>
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                Something went wrong
              </h1>
              <p className="text-sm leading-relaxed text-[var(--text-secondary,#5a5a58)]">
                Your saved background data is safe. Try reloading or return to
                the home page.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => reset()}
                className="clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-5 py-2.5 text-sm font-semibold"
              >
                <ArrowClockwise size={16} weight="bold" aria-hidden="true" />
                <span>Try again</span>
              </button>

              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-sm font-medium"
              >
                <House size={16} weight="duotone" aria-hidden="true" />
                <span>Back home</span>
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
