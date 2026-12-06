"use client";

import { Intersect, List, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useReducer, useRef } from "react";
import { ThemeToggle } from "@/components/theme-toggle";

const LANDING_NAV_LINKS = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#privacy", label: "Privacy" },
] as const;

export type LandingNavAction =
  | { type: "toggle" }
  | { type: "close" }
  | { type: "escape" }
  | { type: "linkClick" };

/** Pure state transition for the mobile landing navigation menu. */
export function landingNavReducer(
  open: boolean,
  action: LandingNavAction
): boolean {
  switch (action.type) {
    case "toggle":
      return !open;
    case "close":
    case "escape":
    case "linkClick":
      return false;
  }
}

interface LandingNavProps {
  defaultOpen?: boolean;
}

/** Sticky landing navbar with desktop anchor links and a clay mobile dropdown sheet. */
export function LandingNav({ defaultOpen = false }: LandingNavProps) {
  const [open, dispatch] = useReducer(landingNavReducer, defaultOpen);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        dispatch({ type: "escape" });
        menuButtonRef.current?.focus();
      }
    }

    function handlePointerDown(event: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        dispatch({ type: "close" });
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  function handleLinkClick() {
    dispatch({ type: "linkClick" });
  }

  return (
    <header className="sticky top-0 z-30 -mt-5 bg-[var(--bg-page)] pt-2 pb-2 sm:-mt-6 sm:pt-3 sm:pb-2.5">
      <div ref={containerRef} className="relative">
        <div className="flex h-14 items-center justify-between gap-3 rounded-2xl border border-[var(--border-clay)] bg-[var(--bg-page)] px-3.5 shadow-[var(--shadow-clay-pill)] sm:h-16 sm:px-5">
          <Link
            href="/"
            className="clay-focus inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-1"
          >
            <span className="clay-chip-sage inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl!">
              <Intersect size={18} weight="bold" aria-hidden="true" />
            </span>
            <span className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Overlap
            </span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-1 md:flex"
          >
            {LANDING_NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="clay-focus inline-flex min-h-11 items-center rounded-full px-3.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-soft)] hover:text-[var(--text-primary)]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <ThemeToggle />
            <Link
              href="/sign-in"
              className="clay-btn-primary clay-focus inline-flex min-h-11 items-center justify-center px-4 text-sm font-semibold"
            >
              Sign in
            </Link>
          </div>

          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => dispatch({ type: "toggle" })}
            aria-label={open ? "close menu" : "open menu"}
            aria-expanded={open}
            aria-controls="landing-mobile-menu"
            className="clay-btn-secondary clay-focus inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center md:hidden"
          >
            {open ? (
              <X size={20} weight="bold" aria-hidden="true" />
            ) : (
              <List size={20} weight="bold" aria-hidden="true" />
            )}
          </button>
        </div>

        {open ? (
          <div
            id="landing-mobile-menu"
            className="clay-card absolute inset-x-0 top-full z-40 mt-2 space-y-2.5 p-3 md:hidden"
          >
            <nav
              aria-label="Mobile sections"
              className="flex flex-col gap-1"
            >
              {LANDING_NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={handleLinkClick}
                  className="clay-focus flex min-h-12 w-full items-center rounded-xl px-3.5 text-base font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-soft)]"
                >
                  {item.label}
                </a>
              ))}
            </nav>

            <div className="flex min-h-12 items-center justify-between rounded-xl border border-[var(--border-clay)] bg-[var(--bg-surface-soft)] px-3.5 py-2">
              <span className="text-sm font-medium text-[var(--text-secondary)]">
                Theme
              </span>
              <ThemeToggle />
            </div>

            <Link
              href="/sign-in"
              onClick={handleLinkClick}
              className="clay-btn-primary clay-focus flex min-h-12 w-full items-center justify-center px-4 text-sm font-semibold"
            >
              Sign in
            </Link>
          </div>
        ) : null}
      </div>
    </header>
  );
}
