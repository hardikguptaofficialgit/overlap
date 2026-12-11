"use client";

import {
  CalendarCheck,
  CheckSquareOffset,
  EnvelopeSimple,
  Intersect,
  SunHorizon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/today", label: "Today", icon: SunHorizon },
  { href: "/matches", label: "Matches", icon: Intersect },
  { href: "/emails", label: "Drafts", icon: EnvelopeSimple },
  { href: "/track", label: "Board", icon: CheckSquareOffset },
  { href: "/tasks", label: "Tasks", icon: CalendarCheck },
] as const;

const PUBLIC_NAV_HIDDEN_PATHS = new Set([
  "/",
  "/sign-in",
  "/signin",
  "/privacy",
  "/terms",
  "/docs/mcp",
]);

/** Client navigation links that highlight the active Overlap route. */
export function ShellNav({ variant }: { variant: "desktop" | "mobile" }) {
  const pathname = usePathname();

  if (PUBLIC_NAV_HIDDEN_PATHS.has(pathname)) {
    return null;
  }

  if (variant === "desktop") {
    return (
      <nav
        aria-label="Primary"
        className="hidden md:flex min-w-0 items-center gap-1 lg:gap-1.5 clay-pill p-1 lg:p-1.5"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active =
            pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={`clay-focus inline-flex min-h-9 items-center gap-1 lg:gap-1.5 rounded-full px-2.5 lg:px-3.5 py-1.5 text-xs lg:text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? "clay-chip-sage"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon
                size={16}
                weight={active ? "fill" : "regular"}
                aria-hidden="true"
                className="shrink-0"
              />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Mobile primary"
      className="px-3 pb-2.5 sm:px-6 md:hidden"
    >
      <div className="clay-pill grid grid-cols-5 gap-0.5 p-1 sm:gap-1">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active =
            pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={`clay-focus flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[10px] font-semibold leading-tight transition-colors sm:px-1 sm:text-[11px] ${
                active
                  ? "clay-chip-sage"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon
                size={16}
                weight={active ? "fill" : "regular"}
                aria-hidden="true"
                className="shrink-0"
              />
              <span className="truncate max-w-full">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
