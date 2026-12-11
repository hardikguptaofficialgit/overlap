"use client";

import {
  ArrowsClockwise,
  Check,
  EnvelopeSimple,
  Info,
  ShieldCheck,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  ConfidenceLabel,
  EmailConfidenceResult,
} from "@/lib/email/confidence";
import type { EmailCostSummary } from "@/lib/email/cost";
import type { EmailConfidence } from "@/lib/types";

interface ConfidenceApiResponse extends EmailConfidenceResult {
  costPer1k: EmailCostSummary;
}

export interface EmailConfidenceBadgeProps {
  confidence?: EmailConfidence;
  email?: string | null;
  personId?: string;
  compact?: boolean;
  autoLoad?: boolean;
  draftId?: string;
  selectedEmail?: string | null;
  onSelectEmail?: (email: string) => void;
  align?: "left" | "right";
}

function pillClassForLabel(label: ConfidenceLabel): string {
  switch (label) {
    case "High":
      return "clay-chip-sage";
    case "Medium":
      return "clay-chip-sky";
    case "Low":
      return "clay-chip-peach";
    case "None":
      return "clay-pill text-[var(--text-secondary)]";
  }
}

function mxSummaryText(data: ConfidenceApiResponse): string {
  if (data.mxStatus === "mx") {
    const primary = data.mxHosts[0] ?? data.domain ?? "mail host";
    const extra =
      data.mxHosts.length > 1 ? ` (+${data.mxHosts.length - 1} more)` : "";
    return `MX found: ${primary}${extra}`;
  }
  if (data.mxStatus === "a_only") {
    return "No MX record; A record fallback only";
  }
  if (data.timedOut) {
    return "DNS lookup timed out (3s)";
  }
  return "No MX or A records found";
}

/**
 * Displays founder email availability or live pattern+MX confidence with
 * lazy/recheck popover, honest limits, cost-per-1k table, and "Use this address".
 */
export function EmailConfidenceBadge({
  confidence = "unknown",
  email,
  personId,
  compact = false,
  autoLoad = false,
  draftId,
  selectedEmail,
  onSelectEmail,
  align = "left",
}: EmailConfidenceBadgeProps) {
  const router = useRouter();
  const popoverId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(Boolean(personId && autoLoad));
  const [selectingEmail, setSelectingEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [data, setData] = useState<ConfidenceApiResponse | null>(null);

  const fetchConfidence = useCallback(
    async (recheck = false) => {
      if (!personId) return;
      setLoading(true);
      setError(null);
      try {
        const suffix = recheck ? "?recheck=true" : "";
        const res = await fetch(
          `/api/people/${encodeURIComponent(personId)}/email-confidence${suffix}`
        );
        const json = (await res.json()) as ConfidenceApiResponse & {
          error?: { message?: string };
        };
        if (!res.ok) {
          setError(json.error?.message ?? "Could not check domain MX records.");
          return;
        }
        setData(json);
      } catch {
        setError("Could not check domain MX records.");
      } finally {
        setLoading(false);
      }
    },
    [personId]
  );

  useEffect(() => {
    if (!personId || !autoLoad) return;
    let cancelled = false;

    async function loadInitial() {
      try {
        const res = await fetch(
          `/api/people/${encodeURIComponent(personId!)}/email-confidence`
        );
        const json = (await res.json()) as ConfidenceApiResponse & {
          error?: { message?: string };
        };
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error?.message ?? "Could not check domain MX records.");
          return;
        }
        setData(json);
      } catch {
        if (!cancelled) {
          setError("Could not check domain MX records.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [personId, autoLoad]);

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

  // Static display fallback when no personId is provided (e.g. company card links)
  if (!personId) {
    const staticLabel =
      confidence === "unknown" || !email
        ? "No email on file"
        : `${confidence === "listed" ? "Email listed" : "Pattern match"} · ${email}`;
    const staticClass =
      confidence === "listed" && email ? "clay-chip-sage" : "clay-pill";
    return (
      <span
        className={`${staticClass} inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-[var(--text-secondary)]`}
      >
        <EnvelopeSimple size={14} weight="duotone" aria-hidden="true" />
        <span>{staticLabel}</span>
      </span>
    );
  }

  function handleToggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    setActionNotice(null);
    if (nextOpen && !data && !loading) {
      void fetchConfidence(false);
    }
  }

  async function handleUseAddress(candidateEmail: string) {
    if (selectingEmail) return;
    setSelectingEmail(candidateEmail);
    setError(null);
    setActionNotice(null);
    try {
      if (draftId) {
        const res = await fetch(`/api/drafts/${encodeURIComponent(draftId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ toEmail: candidateEmail }),
        });
        const json = (await res.json()) as {
          error?: { message?: string };
        };
        if (!res.ok) {
          setError(json.error?.message ?? "Could not set draft To address.");
          return;
        }
        onSelectEmail?.(candidateEmail);
        setActionNotice(`Set To: ${candidateEmail}`);
        setOpen(false);
      } else {
        const res = await fetch("/api/drafts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            personId,
            generate: true,
            tone: "short",
            toEmail: candidateEmail,
          }),
        });
        const json = (await res.json()) as {
          draft?: { id: string };
          error?: { message?: string };
        };
        if (!res.ok || !json.draft?.id) {
          setError(json.error?.message ?? "Could not create draft.");
          return;
        }
        router.push(`/emails/${json.draft.id}`);
      }
    } catch {
      setError("Could not update draft address.");
    } finally {
      setSelectingEmail(null);
    }
  }

  const badgeClass = data
    ? pillClassForLabel(data.label)
    : "clay-pill text-[var(--text-secondary)]";

  const pillText = data
    ? compact
      ? `${data.score} · ${data.label}`
      : `${data.score} · ${data.label} email pattern`
    : loading
      ? "Checking MX..."
      : compact
        ? "Email check"
        : "Check email pattern";

  const BadgeIcon = data
    ? data.label === "High"
      ? ShieldCheck
      : data.label === "None"
        ? Warning
        : EnvelopeSimple
    : EnvelopeSimple;

  const activeAddress = selectedEmail ?? email ?? null;

  return (
    <div className="relative inline-block text-left">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={handleToggle}
        className={`${badgeClass} clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold`}
      >
        <BadgeIcon size={14} weight="bold" aria-hidden="true" />
        <span>{pillText}</span>
      </button>

      {open ? (
        <div
          ref={panelRef}
          id={popoverId}
          role="dialog"
          aria-label="Email confidence details"
          className={`clay-card z-40 max-h-[78vh] overflow-y-auto p-4 text-xs max-sm:fixed max-sm:inset-x-4 max-sm:top-24 sm:absolute sm:mt-2 sm:w-96 sm:max-w-[calc(100vw-2rem)] ${
            align === "right" ? "sm:right-0" : "sm:left-0"
          }`}
        >
          <div className="flex items-start justify-between gap-2 border-b border-[var(--border-clay)] pb-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Email pattern guesses
              </p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {data?.domain
                  ? `${data.domain} · Pattern + DNS MX`
                  : "Pattern + DNS MX check"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchConfidence(true)}
                className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:px-2.5 sm:py-1"
              >
                <ArrowsClockwise
                  size={12}
                  weight="bold"
                  aria-hidden="true"
                  className={loading ? "animate-spin" : ""}
                />
                <span>Recheck</span>
              </button>
              <button
                type="button"
                aria-label="Close email confidence popover"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className="clay-btn-secondary clay-focus inline-flex h-10 w-10 cursor-pointer items-center justify-center sm:h-8 sm:w-8"
              >
                <X size={13} weight="bold" aria-hidden="true" />
              </button>
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              className="clay-chip-peach mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-[11px] font-medium"
            >
              <Warning size={14} weight="bold" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          {actionNotice ? (
            <div
              role="status"
              aria-live="polite"
              className="clay-chip-sage mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-[11px] font-medium"
            >
              <Check size={14} weight="bold" aria-hidden="true" />
              <span>{actionNotice}</span>
            </div>
          ) : null}

          {loading && !data ? (
            <p className="clay-inset mt-3 px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
              Checking DNS MX records...
            </p>
          ) : data ? (
            <div className="mt-3 space-y-3">
              {/* MX status & overall score */}
              <div className="clay-card-soft space-y-1.5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {mxSummaryText(data)}
                  </span>
                  <span
                    className={`${pillClassForLabel(data.label)} px-2 py-0.5 font-mono text-[11px] font-semibold`}
                  >
                    {data.score}/100 · {data.label}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {data.reason}
                </p>
              </div>

              {/* Ranked candidates */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Ranked candidates (pattern)
                </p>
                {data.candidates.length === 0 ? (
                  <p className="clay-inset px-3 py-2.5 text-[11px] text-[var(--text-muted)]">
                    No candidates could be generated for this domain.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {data.candidates.map((candidate) => {
                      const isSelected = activeAddress === candidate.email;
                      const isBusy = selectingEmail === candidate.email;
                      return (
                        <li
                          key={candidate.email}
                          className="clay-inset flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="truncate font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                              {candidate.email}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                              <span>{candidate.pattern}</span>
                              <span>·</span>
                              <span className="font-mono font-semibold text-[var(--text-secondary)]">
                                {candidate.score} ({candidate.label})
                              </span>
                              <span>·</span>
                              <span>{candidate.emailConfidence}</span>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={selectingEmail !== null}
                            onClick={() => void handleUseAddress(candidate.email)}
                            className={`${
                              isSelected ? "clay-chip-sage" : "clay-btn-secondary"
                            } clay-focus inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 px-3 py-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:px-2.5 sm:py-1`}
                          >
                            {isSelected ? (
                              <Check size={11} weight="bold" aria-hidden="true" />
                            ) : null}
                            <span>
                              {isBusy
                                ? "Saving..."
                                : isSelected
                                  ? "Selected"
                                  : "Use this address"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Honest limits */}
              <div className="clay-card-soft flex items-start gap-2 p-3 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                <Info
                  size={14}
                  weight="bold"
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                <p>{data.limits}</p>
              </div>

              {/* Cost per 1,000 table */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Cost per 1,000 checks
                  </p>
                  <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                    {data.costPer1k.thisCheckLabel}
                  </span>
                </div>
                <div className="clay-inset overflow-hidden">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <tbody>
                      {data.costPer1k.methods.map((method) => (
                        <tr
                          key={method.id}
                          className="border-b border-[var(--border-clay)] last:border-b-0"
                        >
                          <td className="px-2.5 py-1.5 font-medium text-[var(--text-primary)]">
                            {method.label}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-[var(--text-secondary)]">
                            {method.costPer1kLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
