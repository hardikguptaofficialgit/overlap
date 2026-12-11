"use client";

import { ArrowUpRight, Lightning, X } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import type { WhyNowItem } from "@/lib/whynow";

interface WhyNowPillProps {
  items: WhyNowItem[];
  companyName: string;
  variant?: "row" | "detail";
}

/**
 * Small pastel "Why now" line with an accessible popover listing up to 3 public
 * signal lines, freshness labels, and sources. Renders nothing when empty.
 */
export function WhyNowPill({
  items,
  companyName,
  variant = "row",
}: WhyNowPillProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverId = useId();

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
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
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

  if (items.length === 0) {
    return null;
  }

  const lead = items[0]!;
  const extraCount = items.length - 1;

  return (
    <div
      ref={containerRef}
      className={`relative ${variant === "detail" ? "inline-block max-w-full" : "inline-block max-w-full"}`}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((prev) => !prev)}
        className="clay-chip-butter clay-focus inline-flex min-h-10 max-w-full cursor-pointer items-center gap-1.5 px-3 py-1.5 text-left text-xs font-medium"
      >
        <Lightning size={13} weight="bold" aria-hidden="true" className="shrink-0" />
        <span className="font-semibold shrink-0">Why now:</span>
        <span className="truncate">{lead.text}</span>
        {extraCount > 0 ? (
          <span className="shrink-0 font-mono text-[11px] opacity-80">
            +{extraCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label={`Why now signals for ${companyName}`}
          className="clay-card z-40 space-y-3 p-4 text-xs max-sm:fixed max-sm:inset-x-4 max-sm:top-24 max-sm:max-h-[75vh] max-sm:overflow-y-auto sm:absolute sm:left-0 sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2.5rem)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              Why now · {companyName}
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label="Close Why now sources"
              className="clay-focus inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:h-7 sm:w-7"
            >
              <X size={13} weight="bold" aria-hidden="true" />
            </button>
          </div>

          <ul className="space-y-2">
            {items.map((item, idx) => (
              <li
                key={`${item.kind}-${idx}`}
                className="clay-inset space-y-1.5 px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="clay-pill px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                    {item.freshness}
                  </span>
                  <a
                    href={item.source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="clay-focus inline-flex min-h-10 items-center gap-1 font-mono text-[11px] font-medium text-[var(--text-primary)] hover:underline sm:min-h-0"
                  >
                    <span>Source</span>
                    <ArrowUpRight size={11} weight="bold" aria-hidden="true" />
                  </a>
                </div>
                <p className="leading-relaxed text-[var(--text-primary)]">
                  {item.text}
                </p>
              </li>
            ))}
          </ul>

          <p className="text-[11px] text-[var(--text-muted)]">
            Public signal — verify at source before mentioning in outreach.
          </p>
        </div>
      ) : null}
    </div>
  );
}
