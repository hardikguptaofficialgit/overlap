"use client";

import { Cpu, Feather, Sparkle } from "@phosphor-icons/react";
import type { AiEngine } from "@/lib/ai/provider";
import type { DraftEngine } from "@/lib/types";

export type EngineBadgeValue = AiEngine | DraftEngine;

interface EngineBadgeProps {
  engine: EngineBadgeValue;
  title?: string;
  compact?: boolean;
}

/**
 * Displays the engine label (Gemini / Meta Muse / Rules or Template)
 * wherever AI-assisted output appears.
 */
export function EngineBadge({
  engine,
  title = "Generation engine",
  compact = false,
}: EngineBadgeProps) {
  const label =
    engine === "gemini"
      ? "Gemini"
      : engine === "meta"
        ? "Meta Muse"
        : engine === "template"
          ? "Template"
          : "Rules";

  return (
    <span
      className={`clay-pill inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] ${
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]"
      }`}
      title={title}
    >
      {engine === "gemini" ? (
        <Sparkle size={compact ? 11 : 12} weight="bold" aria-hidden="true" />
      ) : engine === "meta" ? (
        <Feather size={compact ? 11 : 12} weight="bold" aria-hidden="true" />
      ) : (
        <Cpu size={compact ? 11 : 12} weight="bold" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}
