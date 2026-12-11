"use client";

import {
  Buildings,
  CalendarCheck,
  CheckSquareOffset,
  EnvelopeSimple,
  Intersect,
  MagnifyingGlass,
  Moon,
  RocketLaunch,
  SignIn,
  SignOut,
  SlidersHorizontal,
  Sun,
  SunHorizon,
  User,
  X,
} from "@phosphor-icons/react";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { SearchIndexPayload } from "@/app/api/search-index/route";
import { signOutAction } from "@/lib/auth/actions";

interface CommandPaletteProps {
  isAuthenticated: boolean;
}

type PaletteAction =
  | { kind: "navigate"; href: string }
  | { kind: "edit-background" }
  | { kind: "toggle-theme" }
  | { kind: "sign-out" }
  | { kind: "draft-person"; personId: string };

interface PaletteItem {
  id: string;
  group: "Actions" | "Founders" | "Companies" | "Draft";
  label: string;
  subtitle?: string;
  keywords?: string;
  action: PaletteAction;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute("disabled") && el.tabIndex !== -1
  );
}

/**
 * Accessible Cmd-K / Ctrl-K command palette with visible shell trigger button,
 * client search over GET /api/search-index, navigation, theme, sign-out, and draft creation.
 */
export function CommandPalette({ isAuthenticated }: CommandPaletteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [indexData, setIndexData] = useState<SearchIndexPayload | null>(null);
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [creatingPersonId, setCreatingPersonId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const indexFetchStartedRef = useRef(false);
  const listboxId = useId();

  const ensureIndexLoaded = useCallback(() => {
    if (!isAuthenticated || indexFetchStartedRef.current) return;
    indexFetchStartedRef.current = true;
    setLoadingIndex(true);
    fetch("/api/search-index")
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as SearchIndexPayload;
      })
      .then((payload) => {
        if (payload) {
          setIndexData(payload);
        } else {
          indexFetchStartedRef.current = false;
        }
      })
      .catch(() => {
        indexFetchStartedRef.current = false;
      })
      .finally(() => {
        setLoadingIndex(false);
      });
  }, [isAuthenticated]);

  const closePalette = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
    setError(null);
  }, []);

  const openPalette = useCallback(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : triggerRef.current;
    setOpen(true);
    setActiveIndex(0);
    setError(null);
    ensureIndexLoaded();
  }, [ensureIndexLoaded]);

  useEffect(() => {
    function onGlobalKeyDown(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        if (open) {
          closePalette();
        } else {
          openPalette();
        }
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [open, openPalette, closePalette]);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const returnTarget = previousFocusRef.current ?? triggerRef.current;
      requestAnimationFrame(() => returnTarget?.focus());
    }
  }, [open]);

  const handleDraftToPerson = useCallback(
    async (personId: string) => {
      if (creatingPersonId) return;
      setCreatingPersonId(personId);
      setError(null);
      try {
        const res = await fetch("/api/drafts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ personId, generate: true, tone: "short" }),
        });
        const data = (await res.json()) as {
          draft?: { id: string };
          error?: { message?: string };
        };
        if (!res.ok || !data.draft?.id) {
          setError(data.error?.message ?? "Could not create draft.");
          setCreatingPersonId(null);
          return;
        }
        setCreatingPersonId(null);
        setOpen(false);
        setQuery("");
        router.push(`/emails/${data.draft.id}`);
      } catch {
        setError("Could not create draft.");
        setCreatingPersonId(null);
      }
    },
    [creatingPersonId, router]
  );

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const isDark = resolvedTheme === "dark";

    const actionItems: PaletteItem[] = [
      {
        id: "action-today",
        group: "Actions",
        label: "Go to Today",
        subtitle: "Action queue, approvals, and outreach funnel",
        keywords: "today action funnel analytics follow-ups approvals",
        action: { kind: "navigate", href: "/today" },
      },
      {
        id: "action-matches",
        group: "Actions",
        label: "Go to Matches",
        subtitle: "Ranked founders with shared overlap",
        keywords: "matches overlap founders",
        action: { kind: "navigate", href: "/matches" },
      },
      {
        id: "action-companies",
        group: "Actions",
        label: "Go to Companies",
        subtitle: "Browse 45 startups and signals",
        keywords: "companies startups directory",
        action: { kind: "navigate", href: "/companies" },
      },
      {
        id: "action-drafts",
        group: "Actions",
        label: "Go to Drafts",
        subtitle: "Review and edit saved cold emails",
        keywords: "drafts emails outreach",
        action: { kind: "navigate", href: "/emails" },
      },
      {
        id: "action-board",
        group: "Actions",
        label: "Go to Board",
        subtitle: "Follow-ups and reply tracking",
        keywords: "board track follow-up",
        action: { kind: "navigate", href: "/track" },
      },
      {
        id: "action-tasks",
        group: "Actions",
        label: "Go to Tasks",
        subtitle: "Follow-up reminders and Google Calendar",
        keywords: "tasks calendar follow-up reminders",
        action: { kind: "navigate", href: "/tasks" },
      },
      {
        id: "action-start",
        group: "Actions",
        label: "Go to Start",
        subtitle: "Onboarding and CV setup",
        keywords: "start onboarding cv",
        action: { kind: "navigate", href: "/start" },
      },
      {
        id: "action-edit-background",
        group: "Actions",
        label: "Edit my background",
        subtitle: "Update your facts, city, and target sectors",
        keywords: "edit background profile facts cv",
        action: { kind: "edit-background" },
      },
      {
        id: "action-theme",
        group: "Actions",
        label: isDark
          ? "Toggle theme (Switch to Light)"
          : "Toggle theme (Switch to Dark)",
        subtitle: "Switch appearance mode",
        keywords: "theme dark light toggle mode",
        action: { kind: "toggle-theme" },
      },
      isAuthenticated
        ? {
            id: "action-sign-out",
            group: "Actions",
            label: "Sign out",
            subtitle: "End your current session",
            keywords: "sign out logout session",
            action: { kind: "sign-out" },
          }
        : {
            id: "action-sign-in",
            group: "Actions",
            label: "Sign in",
            subtitle: "Open sign-in page",
            keywords: "sign in login",
            action: { kind: "navigate", href: "/sign-in" },
          },
    ];

    const filteredActions = q
      ? actionItems.filter((item) =>
          [item.label, item.subtitle ?? "", item.keywords ?? ""].some((text) =>
            text.toLowerCase().includes(q)
          )
        )
      : actionItems;

    if (!indexData) {
      return filteredActions;
    }

    const searchPhrase = q.startsWith("draft email to ")
      ? q.slice("draft email to ".length).trim()
      : q.startsWith("draft ")
        ? q.slice("draft ".length).trim()
        : q;

    const matchedPeople = (
      searchPhrase
        ? indexData.people.filter((p) =>
            [p.name, p.role, p.companyName, p.sector, p.location].some((f) =>
              f.toLowerCase().includes(searchPhrase)
            )
          )
        : indexData.people.slice(0, 4)
    ).slice(0, 6);

    const matchedCompanies = (
      searchPhrase
        ? indexData.companies.filter((c) =>
            [c.name, c.sector, c.city, c.stage, c.oneLiner].some((f) =>
              f.toLowerCase().includes(searchPhrase)
            )
          )
        : indexData.companies.slice(0, 4)
    ).slice(0, 6);

    const draftActions: PaletteItem[] = matchedPeople.slice(0, 4).map((p) => ({
      id: `draft-${p.id}`,
      group: "Draft",
      label: `Draft email to ${p.name}`,
      subtitle: `${p.role} @ ${p.companyName}`,
      action: { kind: "draft-person", personId: p.id },
    }));

    const personItems: PaletteItem[] = matchedPeople.map((p) => ({
      id: `person-${p.id}`,
      group: "Founders",
      label: p.name,
      subtitle: `${p.role} @ ${p.companyName} · ${p.sector}`,
      action: { kind: "navigate", href: `/people/${p.id}` },
    }));

    const companyItems: PaletteItem[] = matchedCompanies.map((c) => ({
      id: `company-${c.id}`,
      group: "Companies",
      label: c.name,
      subtitle: `${c.sector} · ${c.stage} · ${c.city}`,
      action: { kind: "navigate", href: `/companies/${c.id}` },
    }));

    if (q.startsWith("draft")) {
      return [
        ...draftActions,
        ...filteredActions,
        ...personItems,
        ...companyItems,
      ];
    }
    if (q) {
      return [
        ...personItems,
        ...draftActions,
        ...companyItems,
        ...filteredActions,
      ];
    }
    return [
      ...filteredActions,
      ...draftActions.slice(0, 2),
      ...personItems.slice(0, 3),
      ...companyItems.slice(0, 3),
    ];
  }, [query, resolvedTheme, isAuthenticated, indexData]);

  const executeItem = useCallback(
    async (item: PaletteItem) => {
      switch (item.action.kind) {
        case "navigate":
          closePalette();
          router.push(item.action.href);
          break;
        case "edit-background":
          closePalette();
          if (pathname === "/matches") {
            window.dispatchEvent(new CustomEvent("overlap:edit-background"));
          } else {
            router.push("/matches?edit=profile");
          }
          break;
        case "toggle-theme":
          setTheme(resolvedTheme === "dark" ? "light" : "dark");
          closePalette();
          break;
        case "sign-out":
          closePalette();
          void signOutAction();
          break;
        case "draft-person":
          await handleDraftToPerson(item.action.personId);
          break;
      }
    },
    [
      closePalette,
      router,
      pathname,
      setTheme,
      resolvedTheme,
      handleDraftToPerson,
    ]
  );

  const safeActiveIndex =
    items.length === 0 ? -1 : Math.min(activeIndex, items.length - 1);

  useEffect(() => {
    if (safeActiveIndex >= 0) {
      optionRefs.current[safeActiveIndex]?.scrollIntoView({ block: "nearest" });
    }
  }, [safeActiveIndex]);

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
      return;
    }

    if (event.key === "Tab" && dialogRef.current) {
      const focusables = getFocusableElements(dialogRef.current);
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % items.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      return;
    }

    if (event.key === "Enter" && safeActiveIndex >= 0) {
      const target = items[safeActiveIndex];
      if (target) {
        event.preventDefault();
        void executeItem(target);
      }
    }
  }

  function renderIcon(item: PaletteItem) {
    if (item.group === "Companies") {
      return <Buildings size={15} weight="duotone" aria-hidden="true" />;
    }
    if (item.group === "Founders") {
      return <User size={15} weight="duotone" aria-hidden="true" />;
    }
    if (item.group === "Draft") {
      return <EnvelopeSimple size={15} weight="bold" aria-hidden="true" />;
    }
    switch (item.id) {
      case "action-today":
        return <SunHorizon size={15} weight="duotone" aria-hidden="true" />;
      case "action-matches":
        return <Intersect size={15} weight="bold" aria-hidden="true" />;
      case "action-companies":
        return <Buildings size={15} weight="duotone" aria-hidden="true" />;
      case "action-drafts":
        return <EnvelopeSimple size={15} weight="duotone" aria-hidden="true" />;
      case "action-board":
        return <CheckSquareOffset size={15} weight="duotone" aria-hidden="true" />;
      case "action-tasks":
        return <CalendarCheck size={15} weight="duotone" aria-hidden="true" />;
      case "action-start":
        return <RocketLaunch size={15} weight="duotone" aria-hidden="true" />;
      case "action-edit-background":
        return <SlidersHorizontal size={15} weight="bold" aria-hidden="true" />;
      case "action-theme":
        return resolvedTheme === "dark" ? (
          <Sun size={15} weight="duotone" aria-hidden="true" />
        ) : (
          <Moon size={15} weight="duotone" aria-hidden="true" />
        );
      case "action-sign-out":
        return <SignOut size={15} weight="bold" aria-hidden="true" />;
      default:
        return <SignIn size={15} weight="duotone" aria-hidden="true" />;
    }
  }

  const activeOptionId =
    safeActiveIndex >= 0 && items[safeActiveIndex]
      ? `palette-opt-${items[safeActiveIndex]!.id}`
      : undefined;

  if (pathname === "/sign-in" || pathname === "/signin") {
    return null;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPalette}
        aria-label="Search companies, founders, and actions (Command+K)"
        title="Search (⌘K)"
        className="clay-btn-secondary clay-focus inline-flex h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-2.5 lg:px-3 text-xs font-medium text-[var(--text-secondary)]"
      >
        <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
        <kbd className="clay-inset hidden lg:inline-flex items-center px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
          ⌘K
        </kbd>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-12 sm:pt-24"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              closePalette();
            }
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onKeyDown={handleDialogKeyDown}
            className="clay-card max-h-[85vh] w-full max-w-xl overflow-y-auto p-4 sm:p-5"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border-clay)] pb-3">
              <MagnifyingGlass
                size={17}
                weight="bold"
                aria-hidden="true"
                className="shrink-0 text-[var(--text-muted)]"
              />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                aria-label="Search companies, founders, or actions"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder={
                  isAuthenticated
                    ? "Search companies, founders, roles, or actions..."
                    : "Search actions or sign in to search startups..."
                }
                className="clay-focus w-full rounded-lg bg-transparent px-1 py-1 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
              />
              <button
                type="button"
                onClick={closePalette}
                aria-label="Close command palette"
                className="clay-btn-secondary clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center sm:h-8 sm:w-8"
              >
                <X size={14} weight="bold" aria-hidden="true" />
              </button>
            </div>

            {error ? (
              <p
                role="alert"
                className="clay-chip-peach mt-3 rounded-xl px-3 py-2 text-xs font-medium"
              >
                {error}
              </p>
            ) : null}

            <div
              id={listboxId}
              role="listbox"
              aria-label="Search results and actions"
              className="mt-3 max-h-80 space-y-1 overflow-y-auto pr-1"
            >
              {loadingIndex && isAuthenticated ? (
                <p className="px-3 py-2 text-xs text-[var(--text-muted)]">
                  Loading search index...
                </p>
              ) : null}

              {items.length === 0 ? (
                <div className="clay-inset px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
                  No matching companies, founders, or actions. Try another term
                  or clear the search input.
                </div>
              ) : (
                items.map((item, idx) => {
                  const isActive = idx === safeActiveIndex;
                  return (
                    <button
                      key={item.id}
                      id={`palette-opt-${item.id}`}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      disabled={Boolean(creatingPersonId)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => void executeItem(item)}
                      className={`clay-focus flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left text-xs transition-colors ${
                        isActive
                          ? "clay-chip-sage"
                          : "hover:bg-[var(--bg-surface-soft)]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="shrink-0">{renderIcon(item)}</span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[var(--text-primary)]">
                            {creatingPersonId &&
                            item.id === `draft-${creatingPersonId}`
                              ? "Opening draft..."
                              : item.label}
                          </p>
                          {item.subtitle ? (
                            <p className="truncate text-[11px] text-[var(--text-secondary)]">
                              {item.subtitle}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <span className="clay-pill shrink-0 px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                        {item.group}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-clay)] pt-2.5 text-[11px] text-[var(--text-muted)]">
              <span>↑↓ navigate · Enter select · Esc close</span>
              {!isAuthenticated ? (
                <span>Sign in to search all 45 startups &amp; 88 founders</span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
