"use client";

import {
  Buildings,
  Check,
  Code,
  Compass,
  GraduationCap,
  MapPin,
  PencilSimple,
  Tag,
  X,
} from "@phosphor-icons/react";
import { useState } from "react";
import type { FactKind, FactSource } from "@/lib/types";

export interface FactChipItem {
  id: string;
  kind: FactKind;
  value: string;
  source: FactSource;
  persisted?: boolean;
}

export const FACT_KIND_META: Record<
  FactKind,
  {
    label: string;
    chipClass: string;
    icon: typeof GraduationCap;
  }
> = {
  education: {
    label: "Education",
    chipClass: "clay-chip-lilac",
    icon: GraduationCap,
  },
  company: {
    label: "Companies",
    chipClass: "clay-chip-sky",
    icon: Buildings,
  },
  skill: {
    label: "Skills",
    chipClass: "clay-chip-sage",
    icon: Code,
  },
  interest: {
    label: "Interests",
    chipClass: "clay-chip-peach",
    icon: Compass,
  },
  location: {
    label: "Locations",
    chipClass: "clay-chip-butter",
    icon: MapPin,
  },
  other: {
    label: "Activities & Other",
    chipClass: "clay-pill",
    icon: Tag,
  },
};

function sourceLabel(source: FactSource): string {
  if (source === "cv") return "CV";
  if (source === "answer") return "answer";
  return "added";
}

interface FactChipProps {
  fact: FactChipItem;
  disabled?: boolean;
  onEdit: (id: string, nextValue: string) => void;
  onRemove: (id: string) => void;
}

/** Editable, removable pastel clay chip representing one extracted background fact. */
export function FactChip({
  fact,
  disabled = false,
  onEdit,
  onRemove,
}: FactChipProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fact.value);
  const meta = FACT_KIND_META[fact.kind];
  const Icon = meta.icon;

  function commitEdit() {
    const trimmed = draft.trim();
    if (trimmed.length >= 2 && trimmed !== fact.value) {
      onEdit(fact.id, trimmed);
    } else {
      setDraft(fact.value);
    }
    setEditing(false);
  }

  function cancelEdit() {
    setDraft(fact.value);
    setEditing(false);
  }

  if (editing) {
    return (
      <div className={`${meta.chipClass} inline-flex items-center gap-1.5 px-2.5 py-1 text-xs`}>
        <Icon size={13} weight="bold" aria-hidden="true" className="shrink-0" />
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitEdit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancelEdit();
            }
          }}
          aria-label={`Edit ${meta.label} fact`}
          autoFocus
          className="clay-focus w-36 rounded-md bg-white/60 px-2 py-0.5 text-base font-medium text-[var(--text-primary)] dark:bg-black/50 sm:text-xs"
        />
        <button
          type="button"
          onClick={commitEdit}
          aria-label="Save fact edit"
          title="Save"
          className="clay-focus inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full hover:opacity-75 sm:h-6 sm:w-6"
        >
          <Check size={13} weight="bold" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={cancelEdit}
          aria-label="Cancel fact edit"
          title="Cancel"
          className="clay-focus inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full hover:opacity-75 sm:h-6 sm:w-6"
        >
          <X size={13} weight="bold" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`${meta.chipClass} inline-flex max-w-full items-center gap-1.5 px-3 py-1.5 text-xs font-medium`}
    >
      <Icon size={13} weight="bold" aria-hidden="true" className="shrink-0" />
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setDraft(fact.value);
          setEditing(true);
        }}
        title="Click to edit"
        className="clay-focus min-h-10 cursor-pointer truncate text-left hover:underline disabled:cursor-not-allowed sm:min-h-0"
      >
        {fact.value}
      </button>
      <span className="shrink-0 rounded-full border border-current/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-75">
        {sourceLabel(fact.source)}
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setDraft(fact.value);
          setEditing(true);
        }}
        aria-label={`Edit ${fact.value}`}
        title="Edit fact"
        className="clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-75 hover:opacity-100 disabled:cursor-not-allowed sm:h-5 sm:w-5"
      >
        <PencilSimple size={12} weight="bold" aria-hidden="true" />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onRemove(fact.id)}
        aria-label={`Remove ${fact.value}`}
        title="Remove fact"
        className="clay-focus inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-75 hover:opacity-100 disabled:cursor-not-allowed sm:h-5 sm:w-5"
      >
        <X size={12} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}
