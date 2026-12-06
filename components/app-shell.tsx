import { Intersect } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { getCurrentUser } from "@/lib/auth/session";
import { CommandPalette } from "./command-palette";
import { ShellHeaderGate } from "./shell-header-gate";
import { ShellNav } from "./shell-nav";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

function NavFallback({ variant }: { variant: "desktop" | "mobile" }) {
  if (variant === "desktop") {
    return (
      <div
        aria-hidden="true"
        className="hidden md:flex h-11 w-64 items-center clay-pill p-1.5"
      />
    );
  }
  return <div aria-hidden="true" className="flex md:hidden h-10 px-4 pb-3" />;
}

async function UserControlsLoader() {
  await connection();
  const user = await getCurrentUser();
  if (!user) {
    return (
      <>
        <UserMenu user={null} />
        <ThemeToggle />
      </>
    );
  }

  return (
    <>
      <CommandPalette isAuthenticated />
      <UserMenu user={user} />
    </>
  );
}

function UserControlsFallback() {
  return (
    <>
      <div
        aria-hidden="true"
        className="clay-pill h-10 w-10 sm:w-16 shrink-0 bg-[var(--bg-surface-soft)]"
      />
      <div
        aria-hidden="true"
        className="clay-pill h-10 w-20 shrink-0 bg-[var(--bg-surface-soft)]"
      />
    </>
  );
}

/** Shared navigation shell for Overlap routes with minimal top nav and user menu. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <Suspense fallback={null}>
        <ShellHeaderGate>
          <header className="sticky top-0 z-30 border-b border-[var(--border-clay)] bg-[var(--bg-page)]">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3.5 sm:gap-4 sm:px-6">
              <Link
                href="/"
                className="clay-focus inline-flex shrink-0 items-center gap-2.5 rounded-full px-1 py-0.5"
              >
                <span className="clay-chip-sage inline-flex h-9 w-9 items-center justify-center">
                  <Intersect size={20} weight="bold" aria-hidden="true" />
                </span>
                <span className="text-lg font-semibold tracking-tight">
                  Overlap
                </span>
              </Link>

              <Suspense fallback={<NavFallback variant="desktop" />}>
                <ShellNav variant="desktop" />
              </Suspense>

              <div className="flex shrink-0 items-center gap-2">
                <Suspense fallback={<UserControlsFallback />}>
                  <UserControlsLoader />
                </Suspense>
              </div>
            </div>

            <Suspense fallback={<NavFallback variant="mobile" />}>
              <ShellNav variant="mobile" />
            </Suspense>
          </header>
        </ShellHeaderGate>
      </Suspense>

      <main className="flex-1 bg-background">
        <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
          {children}
        </div>
      </main>
    </div>
  );
}
