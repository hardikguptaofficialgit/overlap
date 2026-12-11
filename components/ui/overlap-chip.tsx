"use client";

import {
  Buildings,
  Code,
  GraduationCap,
  Heart,
  MapPin,
  Target,
  X,
} from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import type { MatchReason, MatchReasonKind } from "@/lib/types";

export const MATCH_REASON_META: Record<
  MatchReasonKind,
  {
    title: string;
    chipClass: string;
    icon: typeof GraduationCap;
  }
> = {
  education: {
    title: "Education",
    chipClass: "clay-chip-lilac",
    icon: GraduationCap,
  },
  company: {
    title: "Company",
    chipClass: "clay-chip-sky",
    icon: Buildings,
  },
  skill: {
    title: "Skill",
    chipClass: "clay-chip-sage",
    icon: Code,
  },
  location: {
    title: "City",
    chipClass: "clay-chip-butter",
    icon: MapPin,
  },
  interest: {
    title: "Interest",
    chipClass: "clay-chip-peach",
    icon: Heart,
  },
  sector: {
    title: "Sector",
    chipClass: "clay-chip-lilac",
    icon: Target,
  },
};

function splitSourceParts(source: string): string[] {
  return source
    .split(" · ")
    .map((part) => part.trim())
    .filter(Boolean);
}

interface OverlapChipProps {
  reason: MatchReason;
}

/**
 * Pastel clay overlap chip with kind-specific Phosphor icon and accessible source popover.
 */
export function OverlapChip({ reason }: OverlapChipProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverId = useId();

  const meta = MATCH_REASON_META[reason.kind];
  const Icon = meta.icon;
  const sourceParts = splitSourceParts(reason.source);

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

  return (
    <div ref={containerRef} className="relative inline-block max-w-full">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        title={reason.source}
        onClick={() => setOpen((prev) => !prev)}
        className={`${meta.chipClass} clay-focus inline-flex min-h-10 max-w-full cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-medium sm:min-h-8`}
      >
        <Icon size={13} weight="bold" aria-hidden="true" className="shrink-0" />
        <span className="truncate">{reason.label}</span>
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label={`${meta.title} overlap source`}
          className="clay-card z-30 space-y-2 p-3.5 text-xs max-sm:fixed max-sm:inset-x-4 max-sm:top-24 sm:absolute sm:left-0 sm:mt-2 sm:w-72 sm:max-w-[calc(100vw-3rem)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              {meta.title} overlap (+{reason.weight})
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label="Close source details"
              className="clay-focus inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:h-6 sm:w-6"
            >
              <X size={12} weight="bold" aria-hidden="true" />
            </button>
          </div>
          <div className="clay-inset space-y-1 px-3 py-2 text-[var(--text-secondary)]">
            {sourceParts.map((part, idx) => (
              <p key={idx} className="break-words leading-relaxed">
                {part}
              </p>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
