"use client";

import {
  ArrowUpRight,
  CaretDown,
  Lightning,
  MapPin,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useId, useState } from "react";
import { DraftEmailButton } from "@/components/ui/draft-email-button";
import { EmailConfidenceBadge } from "@/components/ui/email-confidence-badge";
import { OverlapChip } from "@/components/ui/overlap-chip";
import { WhyFounderBox } from "@/components/why-founder-box";
import type { Company, MatchReason, Person } from "@/lib/types";
import type { WhyNowItem } from "@/lib/whynow";

interface MatchCardProps {
  person: Person;
  company: Company;
  score: number;
  chips: MatchReason[];
  whyNowItems: WhyNowItem[];
  selected?: boolean;
  selectionDisabled?: boolean;
  onToggleSelect?: (personId: string) => void;
}

/**
 * Clean match row showing founder, grounded overlap chips, and a single Draft email CTA,
 * with Why-now signals, score, and email confidence behind a per-card disclosure.
 */
export function MatchCard({
  person,
  company,
  score,
  chips,
  whyNowItems,
  selected = false,
  selectionDisabled = false,
  onToggleSelect,
}: MatchCardProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const checkboxId = useId();

  return (
    <li
      className={`clay-card space-y-4 p-5 sm:p-6 ${
        selected ? "ring-2 ring-[var(--text-primary)]" : ""
      }`}
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {onToggleSelect ? (
            <label
              htmlFor={checkboxId}
              className={`clay-card-soft inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                selectionDisabled
                  ? "cursor-not-allowed opacity-50"
                  : "cursor-pointer"
              }`}
            >
              <input
                id={checkboxId}
                type="checkbox"
                checked={selected}
                disabled={selectionDisabled}
                onChange={() => onToggleSelect(person.id)}
                aria-label={`Select ${person.name} for batch draft`}
                className="clay-focus h-5 w-5 cursor-pointer rounded accent-[var(--text-primary)] disabled:cursor-not-allowed"
              />
            </label>
          ) : null}

          <div className="min-w-0 flex-1 space-y-2.5">
          <div className="space-y-1">
            <Link
              href={`/people/${person.id}`}
              className="clay-focus inline-flex min-h-10 items-center rounded-md text-base font-semibold tracking-tight hover:underline sm:min-h-0"
            >
              {person.name}
            </Link>

            <p className="text-sm text-[var(--text-secondary)]">
              <span>{person.role} @ </span>
              <Link
                href={`/companies/${company.id}`}
                className="clay-focus inline-flex min-h-10 items-center font-medium text-[var(--text-primary)] hover:underline sm:min-h-0"
              >
                {company.name}
              </Link>
              <span className="mx-1.5 text-[var(--text-muted)]">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin size={13} aria-hidden="true" />
                <span>{person.location}</span>
              </span>
            </p>
          </div>

          {chips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {chips.map((reason, chipIndex) => (
                <OverlapChip
                  key={`${reason.kind}-${reason.personFact}-${chipIndex}`}
                  reason={reason}
                />
              ))}
            </div>
          ) : null}

            <WhyFounderBox personId={person.id} />
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:pl-4">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((prev) => !prev)}
            className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold sm:min-h-10"
          >
            <span>{whyNowItems.length > 0 ? "Why now & details" : "Details"}</span>
            <CaretDown
              size={12}
              weight="bold"
              aria-hidden="true"
              className={`transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>

          <DraftEmailButton personId={person.id} />
        </div>
      </div>

      {open ? (
        <div id={panelId} className="clay-inset space-y-3 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="clay-pill px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                Overlap {score} pts
              </span>
              <EmailConfidenceBadge
                personId={person.id}
                confidence={person.emailConfidence}
                email={person.email}
                compact
                autoLoad={false}
              />
            </div>

            <Link
              href={`/people/${person.id}`}
              className="clay-focus inline-flex min-h-10 items-center gap-1 font-semibold text-[var(--text-primary)] hover:underline sm:min-h-0"
            >
              <span>Founder profile</span>
              <ArrowUpRight size={12} weight="bold" aria-hidden="true" />
            </Link>
          </div>

          {whyNowItems.length > 0 ? (
            <div className="space-y-2 border-t border-[var(--border-clay)] pt-3">
              <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <Lightning size={13} weight="bold" aria-hidden="true" />
                <span>Why now · {company.name}</span>
              </p>

              <ul className="space-y-2">
                {whyNowItems.map((item, idx) => (
                  <li
                    key={`${item.kind}-${idx}`}
                    className="clay-card-soft space-y-1.5 px-3 py-2.5"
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
                        <ArrowUpRight
                          size={11}
                          weight="bold"
                          aria-hidden="true"
                        />
                      </a>
                    </div>
                    <p className="leading-relaxed text-[var(--text-primary)]">
                      {item.text}
                    </p>
                  </li>
                ))}
              </ul>

              <p className="text-[11px] text-[var(--text-muted)]">
                Public signal — verify at source before mentioning.
              </p>
            </div>
          ) : (
            <p className="border-t border-[var(--border-clay)] pt-2.5 text-[11px] text-[var(--text-muted)]">
              No public timing signals recorded for {company.name}.
            </p>
          )}
        </div>
      ) : null}
    </li>
  );
}
