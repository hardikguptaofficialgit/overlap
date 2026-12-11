"use client";

import { ArrowsClockwise, Sparkle } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { EngineBadge } from "@/components/ui/engine-badge";
import type { AiEngine } from "@/lib/ai/provider";

interface SummaryPayload {
  summary: string;
  engine: AiEngine;
}

const clientSummaryCache = new Map<string, SummaryPayload>();

type BoxState =
  | { personId: string; status: "idle" | "loading" }
  | { personId: string; status: "loaded"; data: SummaryPayload }
  | { personId: string; status: "error"; error: string };

async function fetchSummaryForPerson(
  personId: string,
  signal?: AbortSignal
): Promise<
  | { ok: true; data: SummaryPayload }
  | { ok: false; aborted: true }
  | { ok: false; aborted?: false; error: string }
> {
  const hit = clientSummaryCache.get(personId);
  if (hit) {
    return { ok: true, data: hit };
  }

  try {
    const res = await fetch(
      `/api/matches/${encodeURIComponent(personId)}/summary`,
      { signal }
    );
    const json = (await res.json()) as {
      summary?: string;
      engine?: AiEngine;
      error?: { message?: string };
    };
    if (!res.ok || !json.summary) {
      return {
        ok: false,
        error:
          res.status === 429
            ? (json.error?.message ??
                "Summary rate limit reached. Try again shortly.")
            : (json.error?.message ?? "Could not load summary."),
      };
    }
    const next: SummaryPayload = {
      summary: json.summary,
      engine: json.engine ?? "rules",
    };
    clientSummaryCache.set(personId, next);
    return { ok: true, data: next };
  } catch (err) {
    if (
      signal?.aborted ||
      (err instanceof DOMException && err.name === "AbortError")
    ) {
      return { ok: false, aborted: true };
    }
    return { ok: false, error: "Could not load summary." };
  }
}

interface WhyFounderBoxProps {
  personId: string;
  /** When true, fetches immediately on mount instead of waiting for viewport intersection. */
  eager?: boolean;
}

/**
 * Lazy-loaded "Why this founder" 1-2 sentence summary with a clay skeleton
 * and an engine badge (Gemini / Meta Muse / Rules).
 */
export function WhyFounderBox({ personId, eager = false }: WhyFounderBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [boxState, setBoxState] = useState<BoxState>(() => {
    const cached = clientSummaryCache.get(personId);
    if (cached) {
      return { personId, status: "loaded", data: cached };
    }
    return { personId, status: eager ? "loading" : "idle" };
  });

  const cachedForPerson = clientSummaryCache.get(personId);
  const activeState: BoxState =
    boxState.personId === personId
      ? boxState
      : cachedForPerson
        ? { personId, status: "loaded", data: cachedForPerson }
        : { personId, status: eager ? "loading" : "idle" };

  const isLoaded = activeState.status === "loaded";
  const isError = activeState.status === "error";

  useEffect(() => {
    if (isLoaded || isError) return;
    let cancelled = false;
    const controller = new AbortController();

    function startFetch() {
      void fetchSummaryForPerson(personId, controller.signal).then((result) => {
        if (cancelled || (!result.ok && result.aborted)) return;
        if (result.ok) {
          setBoxState({ personId, status: "loaded", data: result.data });
        } else {
          setBoxState({ personId, status: "error", error: result.error });
        }
      });
    }

    if (eager || typeof IntersectionObserver === "undefined") {
      startFetch();
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    const node = containerRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setBoxState({ personId, status: "loading" });
          startFetch();
        }
      },
      { rootMargin: "120px" }
    );

    observer.observe(node);
    return () => {
      cancelled = true;
      controller.abort();
      observer.disconnect();
    };
  }, [personId, eager, isLoaded, isError]);

  async function handleRetry() {
    setBoxState({ personId, status: "loading" });
    const result = await fetchSummaryForPerson(personId);
    if (!result.ok && result.aborted) return;
    if (result.ok) {
      setBoxState({ personId, status: "loaded", data: result.data });
    } else {
      setBoxState({ personId, status: "error", error: result.error });
    }
  }

  const data = activeState.status === "loaded" ? activeState.data : null;
  const errorMsg = activeState.status === "error" ? activeState.error : null;
  const loading = activeState.status === "loading";

  return (
    <div
      ref={containerRef}
      className="clay-inset space-y-2 px-3.5 py-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-secondary)]">
          <Sparkle size={12} weight="bold" aria-hidden="true" />
          <span>Why this founder</span>
        </span>
        {data ? (
          <EngineBadge engine={data.engine} compact title="Summary engine" />
        ) : null}
      </div>

      {data ? (
        <p className="leading-relaxed text-[var(--text-primary)]">
          {data.summary}
        </p>
      ) : errorMsg ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-muted)]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void handleRetry()}
            className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-1.5 text-[11px] font-semibold sm:min-h-0 sm:px-2.5 sm:py-1"
          >
            <ArrowsClockwise size={11} weight="bold" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      ) : (
        <div
          role="status"
          aria-live="polite"
          aria-label={loading ? "Loading founder summary..." : "Preparing summary..."}
          className="space-y-1.5 py-0.5"
        >
          <div className="h-3 w-11/12 rounded-full bg-[var(--bg-surface-soft)]" />
          <div className="h-3 w-3/4 rounded-full bg-[var(--bg-surface-soft)]" />
        </div>
      )}
    </div>
  );
}
