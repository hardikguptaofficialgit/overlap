"use client";

import {
  CheckSquare,
  DownloadSimple,
  EnvelopeSimple,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { MatchCard } from "@/components/match-card";
import { MAX_BATCH_DRAFTS } from "@/lib/validation";
import type { Company, MatchReason, Person } from "@/lib/types";
import type { WhyNowItem } from "@/lib/whynow";

export interface MatchListItem {
  person: Person;
  company: Company;
  score: number;
  chips: MatchReason[];
  whyNowItems: WhyNowItem[];
}

interface MatchesListClientProps {
  items: MatchListItem[];
  exportHref: string;
}

export function MatchesListClient({
  items,
  exportHref,
}: MatchesListClientProps) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const top5Ids = useMemo(
    () => items.slice(0, 5).map((item) => item.person.id),
    [items]
  );

  function toggleSelect(personId: string) {
    setError(null);
    setSelectedIds((prev) => {
      if (prev.includes(personId)) {
        return prev.filter((id) => id !== personId);
      }
      if (prev.length >= MAX_BATCH_DRAFTS) {
        setError(`You can select up to ${MAX_BATCH_DRAFTS} founders per batch.`);
        return prev;
      }
      return [...prev, personId];
    });
  }

  function handleSelectTop5() {
    setError(null);
    if (top5Ids.length === 0) return;
    setSelectedIds(top5Ids);
  }

  function handleClear() {
    setError(null);
    setSelectedIds([]);
  }

  async function handleBatchDraft() {
    if (submitting || selectedIds.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/drafts/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personIds: selectedIds }),
      });
      const data = (await res.json()) as {
        results?: Array<{
          personId: string;
          draftId: string | null;
          error: string | null;
        }>;
        draftIds?: string[];
        error?: { message?: string };
      };

      if (!res.ok) {
        setError(
          data.error?.message ?? "Could not create batch drafts right now."
        );
        return;
      }

      const createdIds = data.draftIds ?? [];
      if (createdIds.length === 0) {
        const firstReason = data.results?.find((r) => r.error)?.error;
        setError(
          firstReason ??
            "All selected founders were skipped (existing drafts or do-not-contact)."
        );
        return;
      }

      const skippedCount = (data.results ?? []).filter((r) => !r.draftId).length;
      const query = new URLSearchParams({ ids: createdIds.join(",") });
      if (skippedCount > 0) {
        query.set("skipped", String(skippedCount));
      }
      router.push(`/emails/triage?${query.toString()}`);
    } catch {
      setError("Could not create batch drafts right now.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={items.length === 0 || submitting}
            onClick={handleSelectTop5}
            className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10 sm:py-2"
          >
            <CheckSquare size={14} weight="bold" aria-hidden="true" />
            <span>Select top 5</span>
          </button>

          <a
            href={exportHref}
            download
            className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
          >
            <DownloadSimple size={14} weight="bold" aria-hidden="true" />
            <span>Export CSV</span>
          </a>
        </div>

        {selectedIds.length > 0 ? (
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {selectedIds.length} of {MAX_BATCH_DRAFTS} max selected
          </p>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="clay-chip-peach flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-medium"
        >
          <WarningCircle size={16} weight="bold" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      <ol className="space-y-4">
        {items.map((match) => {
          const isSelected = selectedSet.has(match.person.id);
          return (
            <MatchCard
              key={match.person.id}
              person={match.person}
              company={match.company}
              score={match.score}
              chips={match.chips}
              whyNowItems={match.whyNowItems}
              selected={isSelected}
              selectionDisabled={
                submitting ||
                (!isSelected && selectedIds.length >= MAX_BATCH_DRAFTS)
              }
              onToggleSelect={toggleSelect}
            />
          );
        })}
      </ol>

      {selectedIds.length > 0 ? (
        <div
          role="region"
          aria-label="Batch draft selection"
          className="clay-card sticky bottom-3 z-30 flex flex-wrap items-center justify-between gap-2.5 px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="clay-chip-sage px-2.5 py-1 text-xs font-semibold">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              disabled={submitting}
              onClick={handleClear}
              className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <X size={13} weight="bold" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleBatchDraft()}
            className="clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            <EnvelopeSimple size={15} weight="bold" aria-hidden="true" />
            <span>{submitting ? "Drafting..." : "Batch draft"}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
