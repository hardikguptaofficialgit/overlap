"use client";

import { EnvelopeSimple } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface DraftEmailButtonProps {
  personId: string;
  label?: string;
  className?: string;
  tone?: "short" | "warm" | "bold";
}

/** Creates a draft stub via POST /api/drafts and navigates to /emails/[draftId]. */
export function DraftEmailButton({
  personId,
  label = "Draft email",
  className = "",
  tone,
}: DraftEmailButtonProps) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personId,
          generate: true,
          ...(tone ? { tone } : {}),
        }),
      });
      const data = (await res.json()) as {
        draft?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !data.draft?.id) {
        setError(data.error?.message ?? "Could not create draft.");
        setCreating(false);
        return;
      }
      router.push(`/emails/${data.draft.id}`);
    } catch {
      setError("Could not create draft.");
      setCreating(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={creating}
        onClick={() => void handleClick()}
        className={`clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10 sm:py-2 ${className}`}
      >
        <EnvelopeSimple size={15} weight="bold" aria-hidden="true" />
        <span>{creating ? "Opening..." : label}</span>
      </button>
      {error ? (
        <span role="alert" className="text-[11px] text-[var(--text-secondary)]">
          {error}
        </span>
      ) : null}
    </div>
  );
}
