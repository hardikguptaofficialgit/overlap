"use client";

import {
  Buildings,
  CheckSquareOffset,
  EnvelopeSimple,
  FileText,
  Users,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/background", label: "Background", icon: FileText },
  { href: "/people", label: "People", icon: Users },
  { href: "/companies", label: "Companies", icon: Buildings },
  { href: "/emails", label: "Emails", icon: EnvelopeSimple },
  { href: "/track", label: "Track", icon: CheckSquareOffset },
] as const;

/** Client navigation links that highlight the active Overlap route. */
export function ShellNav({ variant }: { variant: "desktop" | "mobile" }) {
  const pathname = usePathname();

  if (variant === "desktop") {
    return (
      <nav
        aria-label="Primary"
        className="hidden md:flex items-center gap-1.5 clay-pill p-1.5"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active =
            pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={`clay-focus inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "clay-chip-sage"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon
                size={16}
                weight={active ? "fill" : "regular"}
                aria-hidden="true"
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
      className="flex md:hidden items-center gap-1.5 overflow-x-auto px-4 pb-3 sm:px-6"
    >
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active =
          pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            className={`clay-focus inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ${
              active
                ? "clay-chip-sage"
                : "clay-pill text-[var(--text-secondary)]"
            }`}
          >
            <Icon
              size={15}
              weight={active ? "fill" : "regular"}
              aria-hidden="true"
            />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
