"use client";

import { Funnel, MagnifyingGlass, X } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  type ActiveFilterChip,
  type FilterChipKey,
  buildFilterUrl,
  countPopoverFilters,
  getActiveFilterChips,
  resolveCityOption,
} from "@/lib/filters";
import type { FilterParams } from "@/lib/validation";

interface FiltersPopoverProps {
  pathname: string;
  initialFilters: FilterParams;
  stages: string[];
  cities: string[];
  sectors: string[];
  showSearch?: boolean;
  searchPlaceholder?: string;
  trailingSlot?: ReactNode;
}

const TONE_CLASS: Record<ActiveFilterChip["tone"], string> = {
  sage: "clay-chip-sage",
  lilac: "clay-chip-lilac",
  sky: "clay-chip-sky",
  peach: "clay-chip-peach",
  butter: "clay-chip-butter",
};

/**
 * Progressive-disclosure Filters popover/drawer with URL-backed Zod state,
 * removable pastel chips, and Clear action.
 */
export function FiltersPopover({
  pathname,
  initialFilters,
  stages,
  cities,
  sectors,
  showSearch = false,
  searchPlaceholder = "Search companies...",
  trailingSlot,
}: FiltersPopoverProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();
  const stageId = useId();
  const cityId = useId();
  const sectorId = useId();
  const hiringId = useId();
  const recentId = useId();
  const searchId = useId();

  const [draft, setDraft] = useState<FilterParams>(initialFilters);
  const [searchInput, setSearchInput] = useState(initialFilters.q);

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    function onPointerDown(event: MouseEvent) {
      if (
        panelRef.current &&
        !panelRef.current.contains(event.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  const activeChips = getActiveFilterChips(initialFilters);
  const activePopoverCount = countPopoverFilters(initialFilters);

  function navigateWith(next: FilterParams) {
    setOpen(false);
    router.push(buildFilterUrl(pathname, next));
  }

  function handleApply(e: React.FormEvent) {
    e.preventDefault();
    navigateWith({ ...draft, q: showSearch ? searchInput : initialFilters.q });
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    navigateWith({ ...initialFilters, q: searchInput });
  }

  function handleClearAll() {
    const empty: FilterParams = {
      q: "",
      stage: "",
      city: "",
      sector: "",
      hiring: false,
      recentFunding: false,
    };
    setDraft(empty);
    setSearchInput("");
    navigateWith(empty);
  }

  function handleRemoveChip(key: FilterChipKey) {
    const next: FilterParams = { ...initialFilters };
    if (key === "hiring") {
      next.hiring = false;
    } else if (key === "recentFunding") {
      next.recentFunding = false;
    } else {
      next[key] = "";
    }
    navigateWith(next);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {showSearch ? (
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            className="relative flex-1 min-w-[200px]"
          >
            <label htmlFor={searchId} className="sr-only">
              Search
            </label>
            <MagnifyingGlass
              size={15}
              weight="bold"
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              id={searchId}
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={searchPlaceholder}
              className="clay-inset clay-focus min-h-11 w-full py-2.5 pr-3.5 pl-9 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:min-h-10 sm:py-2 sm:text-sm"
            />
          </form>
        ) : null}

        <div className="relative">
          <button
            ref={triggerRef}
            type="button"
            aria-expanded={open}
            aria-controls={popoverId}
            onClick={() => {
              if (!open) {
                setDraft(initialFilters);
              }
              setOpen((prev) => !prev);
            }}
            className={`clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2 ${
              activePopoverCount > 0 ? "clay-chip-sage" : "clay-btn-secondary"
            }`}
          >
            <Funnel size={14} weight="bold" aria-hidden="true" />
            <span>Filters</span>
            {activePopoverCount > 0 ? (
              <span className="clay-pill px-1.5 py-0.5 font-mono text-[10px]">
                {activePopoverCount}
              </span>
            ) : null}
          </button>

          {open ? (
            <div
              ref={panelRef}
              id={popoverId}
              role="dialog"
              aria-label="Filter results"
              className={`clay-card z-40 p-5 max-sm:fixed max-sm:inset-x-4 max-sm:top-24 max-sm:max-h-[75vh] max-sm:overflow-y-auto sm:absolute sm:mt-2 sm:w-96 sm:max-w-[calc(100vw-2rem)] ${
                showSearch ? "sm:right-0" : "sm:right-0"
              }`}
            >
              <form onSubmit={handleApply} className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Filter</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    aria-label="Close filters"
                    className="clay-btn-secondary clay-focus inline-flex h-10 w-10 cursor-pointer items-center justify-center sm:h-8 sm:w-8"
                  >
                    <X size={13} weight="bold" aria-hidden="true" />
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor={stageId}
                      className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]"
                    >
                      Stage
                    </label>
                    <select
                      id={stageId}
                      value={draft.stage}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, stage: e.target.value }))
                      }
                      className="clay-inset clay-focus min-h-11 w-full px-3 py-2 text-base text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
                    >
                      <option value="">All stages</option>
                      {stages.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={cityId}
                      className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]"
                    >
                      City
                    </label>
                    <select
                      id={cityId}
                      value={resolveCityOption(draft.city, cities)}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, city: e.target.value }))
                      }
                      className="clay-inset clay-focus min-h-11 w-full px-3 py-2 text-base text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
                    >
                      <option value="">All cities</option>
                      {cities.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={sectorId}
                    className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]"
                  >
                    Domain
                  </label>
                  <select
                    id={sectorId}
                    value={draft.sector}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, sector: e.target.value }))
                    }
                    className="clay-inset clay-focus min-h-11 w-full px-3 py-2 text-base text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
                  >
                    <option value="">All domains</option>
                    {sectors.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2 pt-1">
                  <label
                    htmlFor={hiringId}
                    className="clay-card-soft flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-2.5 text-xs font-medium"
                  >
                    <input
                      id={hiringId}
                      type="checkbox"
                      checked={draft.hiring}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          hiring: e.target.checked,
                        }))
                      }
                      className="clay-focus h-4 w-4 rounded accent-[var(--text-primary)]"
                    />
                    <span>Has hiring signal</span>
                  </label>

                  <label
                    htmlFor={recentId}
                    className="clay-card-soft flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-2.5 text-xs font-medium"
                  >
                    <input
                      id={recentId}
                      type="checkbox"
                      checked={draft.recentFunding}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          recentFunding: e.target.checked,
                        }))
                      }
                      className="clay-focus h-4 w-4 rounded accent-[var(--text-primary)]"
                    />
                    <span>Recent funding (last 24 months)</span>
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-clay)] pt-3">
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="clay-btn-secondary clay-focus min-h-10 cursor-pointer px-4 py-2 text-xs font-semibold"
                  >
                    Clear
                  </button>
                  <button
                    type="submit"
                    className="clay-btn-primary clay-focus min-h-10 cursor-pointer px-4 py-2 text-xs font-semibold"
                  >
                    Apply
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
        {trailingSlot}
      </div>

      {activeChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => handleRemoveChip(chip.key)}
              aria-label={`Remove ${chip.label} filter`}
              className={`${TONE_CLASS[chip.tone]} clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium sm:min-h-8 sm:py-1`}
            >
              <span>{chip.label}</span>
              <X size={12} weight="bold" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={handleClearAll}
            className="clay-btn-secondary clay-focus min-h-10 cursor-pointer px-3.5 py-1.5 text-xs font-semibold sm:min-h-8 sm:py-1"
          >
            Clear
          </button>
        </div>
      ) : null}
    </div>
  );
}
