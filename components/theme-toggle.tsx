"use client";

import { Moon, Sun } from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

/** Renders a tactile clay pill toggle that switches between light and dark mode. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted && resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="clay-btn-secondary clay-focus inline-flex h-10 min-w-10 items-center justify-center gap-2 px-2.5 lg:px-3.5 text-sm font-medium cursor-pointer"
    >
      {mounted ? (
        isDark ? (
          <>
            <Sun size={18} weight="duotone" aria-hidden="true" />
            <span className="hidden lg:inline">Light</span>
          </>
        ) : (
          <>
            <Moon size={18} weight="duotone" aria-hidden="true" />
            <span className="hidden lg:inline">Dark</span>
          </>
        )
      ) : (
        <>
          <Moon size={18} weight="duotone" aria-hidden="true" />
          <span className="hidden lg:inline">Theme</span>
        </>
      )}
    </button>
  );
}
