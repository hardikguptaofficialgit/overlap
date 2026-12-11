"use client";

import {
  Buildings,
  CaretDown,
  GearSix,
  Moon,
  SignIn,
  SignOut,
  SlidersHorizontal,
  SpinnerGap,
  Sun,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import { signOutAction } from "@/lib/auth/actions";
import type { SessionUser } from "@/lib/auth/session";

const emptySubscribe = () => () => {};

function getInitials(user: SessionUser): string {
  const source = user.name?.trim() || user.email?.trim() || "U";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function SignOutMenuButton({ onDone }: { onDone: () => void }) {
  const { pending } = useFormStatus();
  const wasPendingRef = useRef(false);

  useEffect(() => {
    if (pending) {
      wasPendingRef.current = true;
    } else if (wasPendingRef.current) {
      wasPendingRef.current = false;
      onDone();
    }
  }, [pending, onDone]);

  return (
    <button
      type="submit"
      role="menuitem"
      disabled={pending}
      aria-busy={pending}
      className="clay-btn-secondary clay-focus flex w-full cursor-pointer items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? (
        <SpinnerGap
          size={15}
          weight="bold"
          className="animate-spin"
          aria-hidden="true"
        />
      ) : (
        <SignOut size={15} weight="bold" aria-hidden="true" />
      )}
      <span>{pending ? "Signing out…" : "Sign out"}</span>
    </button>
  );
}

export function UserMenu({ user }: { user: SessionUser | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        menuRef.current
      ) {
        const items = Array.from(
          menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]')
        );
        if (items.length === 0) return;
        event.preventDefault();
        const currentIndex = items.indexOf(
          document.activeElement as HTMLElement
        );
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIndex =
          currentIndex === -1
            ? 0
            : (currentIndex + delta + items.length) % items.length;
        items[nextIndex]?.focus();
      }
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  if (pathname === "/sign-in" || pathname === "/signin") {
    return null;
  }

  if (!user) {
    return (
      <Link
        href="/sign-in"
        className="clay-btn-secondary clay-focus inline-flex h-10 shrink-0 items-center gap-2 px-3.5 text-sm font-medium"
      >
        <SignIn size={17} weight="duotone" aria-hidden="true" />
        <span>Sign in</span>
      </Link>
    );
  }

  const displayName = user.name?.trim() || user.email?.trim() || "Account";
  const initials = getInitials(user);
  const isDark = mounted && resolvedTheme === "dark";

  function handleOpenBackground() {
    setOpen(false);
    if (pathname === "/matches") {
      window.dispatchEvent(new CustomEvent("overlap:edit-background"));
    } else {
      router.push("/matches?edit=profile");
    }
  }

  function handleToggleTheme() {
    setTheme(isDark ? "light" : "dark");
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls="user-menu-panel"
        aria-label={`Account menu for ${displayName}`}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              requestAnimationFrame(() => {
                const firstItem =
                  menuRef.current?.querySelector<HTMLElement>(
                    '[role="menuitem"]'
                  );
                firstItem?.focus();
              });
            }
            return next;
          });
        }}
        className="clay-btn-secondary clay-focus inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-2 px-2.5 lg:px-3 text-sm font-medium"
      >
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.image}
            alt=""
            referrerPolicy="no-referrer"
            className="h-6 w-6 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="clay-chip-lilac inline-flex h-6 w-6 shrink-0 items-center justify-center text-[11px] font-semibold"
          >
            {initials}
          </span>
        )}
        <span className="hidden max-w-[112px] truncate lg:inline">
          {displayName}
        </span>
        <CaretDown size={13} weight="bold" aria-hidden="true" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          id="user-menu-panel"
          role="menu"
          aria-label="Account menu"
          className="clay-card absolute right-0 z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] space-y-2 p-3"
        >
          <div className="clay-inset space-y-0.5 px-3 py-2">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {user.name || "Signed in"}
            </p>
            {user.email ? (
              <p className="truncate text-xs text-[var(--text-muted)]">
                {user.email}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <Link
              href="/companies"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="clay-focus flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-soft)]"
            >
              <Buildings size={15} weight="duotone" aria-hidden="true" />
              <span>Companies</span>
            </Link>

            <button
              type="button"
              role="menuitem"
              onClick={handleOpenBackground}
              className="clay-focus flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-soft)]"
            >
              <SlidersHorizontal size={15} weight="bold" aria-hidden="true" />
              <span>Background &amp; profile</span>
            </button>

            <Link
              href="/settings"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="clay-focus flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-soft)]"
            >
              <GearSix size={15} weight="duotone" aria-hidden="true" />
              <span>Settings</span>
            </Link>

            <button
              type="button"
              role="menuitem"
              onClick={handleToggleTheme}
              className="clay-focus flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-soft)]"
            >
              <span className="inline-flex items-center gap-2.5">
                {mounted && isDark ? (
                  <Sun size={15} weight="duotone" aria-hidden="true" />
                ) : (
                  <Moon size={15} weight="duotone" aria-hidden="true" />
                )}
                <span>
                  {mounted
                    ? isDark
                      ? "Switch to light"
                      : "Switch to dark"
                    : "Toggle theme"}
                </span>
              </span>
              <span className="clay-pill px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                {mounted ? (isDark ? "Dark" : "Light") : "Theme"}
              </span>
            </button>
          </div>

          <form
            action={signOutAction}
            className="border-t border-[var(--border-clay)] pt-2"
          >
            <SignOutMenuButton onDone={() => setOpen(false)} />
          </form>
        </div>
      ) : null}
    </div>
  );
}
