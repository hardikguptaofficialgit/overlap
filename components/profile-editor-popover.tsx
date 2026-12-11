"use client";

import {
  ArrowsClockwise,
  FloppyDisk,
  Plus,
  SlidersHorizontal,
  X,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  FACT_KIND_META,
  FactChip,
  type FactChipItem,
} from "@/components/ui/fact-chip";
import { FACT_KINDS, cleanFactValue } from "@/lib/extract";
import type { Fact, FactKind, Profile } from "@/lib/types";

interface ProfileEditorPopoverProps {
  profile: Profile | null;
  facts: Fact[];
  sectors: string[];
  defaultName: string;
  defaultEmail: string;
  initialOpen?: boolean;
}

function toChipItems(facts: Fact[]): FactChipItem[] {
  const validKinds = new Set<string>(FACT_KINDS);
  return facts.map((fact) => ({
    id: fact.id,
    kind: (validKinds.has(fact.label) ? fact.label : "other") as FactKind,
    value: fact.value,
    source:
      fact.source === "cv" || fact.source === "answer"
        ? fact.source
        : "manual",
    persisted: true,
  }));
}

/**
 * Popover panel on /matches for editing profile facts, sectors, and refreshing matches.
 */
export function ProfileEditorPopover({
  profile,
  facts: initialFacts,
  sectors,
  defaultName,
  defaultEmail,
  initialOpen = false,
}: ProfileEditorPopoverProps) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [facts, setFacts] = useState<FactChipItem[]>(() =>
    toChipItems(initialFacts)
  );
  const [targetSectors, setTargetSectors] = useState<string[]>(
    profile?.targetSectors ?? profile?.answers?.targetSectors ?? []
  );
  const [cityInput, setCityInput] = useState(
    profile?.answers?.hometown || profile?.answers?.collegeCity || ""
  );
  const [newKind, setNewKind] = useState<FactKind>("skill");
  const [newValue, setNewValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleOpenEvent() {
      setOpen(true);
    }
    window.addEventListener("overlap:edit-background", handleOpenEvent);
    return () => {
      window.removeEventListener("overlap:edit-background", handleOpenEvent);
    };
  }, []);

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

  async function handleAddFact(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const cleaned = cleanFactValue(newValue);
    if (cleaned.length < 2) {
      setError("Enter at least 2 characters.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/profile/facts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add",
          kind: newKind,
          value: cleaned,
          source: "manual",
        }),
      });
      const data = (await res.json()) as {
        facts?: Fact[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Could not add fact.");
        return;
      }
      if (data.facts) {
        setFacts(toChipItems(data.facts));
      }
      setNewValue("");
      setStatus("Added fact and refreshed matches.");
      router.refresh();
    } catch {
      setError("Could not add fact.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEditFact(id: string, nextValue: string) {
    setError(null);
    setStatus(null);
    const target = facts.find((f) => f.id === id);
    if (!target) return;

    setBusy(true);
    try {
      const res = await fetch("/api/profile/facts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit",
          id,
          kind: target.kind,
          value: nextValue,
        }),
      });
      const data = (await res.json()) as {
        facts?: Fact[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Could not update fact.");
        return;
      }
      if (data.facts) {
        setFacts(toChipItems(data.facts));
      }
      setStatus("Updated fact and refreshed matches.");
      router.refresh();
    } catch {
      setError("Could not update fact.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveFact(id: string) {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const res = await fetch("/api/profile/facts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove", id }),
      });
      const data = (await res.json()) as {
        facts?: Fact[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Could not remove fact.");
        return;
      }
      if (data.facts) {
        setFacts(toChipItems(data.facts));
      }
      setStatus("Removed fact and refreshed matches.");
      router.refresh();
    } catch {
      setError("Could not remove fact.");
    } finally {
      setBusy(false);
    }
  }

  function toggleSector(sector: string) {
    setTargetSectors((prev) =>
      prev.includes(sector)
        ? prev.filter((item) => item !== sector)
        : [...prev, sector]
    );
  }

  async function handleSavePreferences() {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const trimmedCity = cityInput.trim();
      const nonAnswerLocations = facts.filter(
        (item) => !(item.kind === "location" && item.source === "answer")
      );
      const hasSameCity =
        trimmedCity.length >= 2 &&
        nonAnswerLocations.some(
          (item) =>
            item.kind === "location" &&
            item.value.toLowerCase() === trimmedCity.toLowerCase()
        );
      const nextFactsPayload = [
        ...nonAnswerLocations.map((item) => ({
          id: item.id,
          kind: item.kind,
          value: item.value,
          source: item.source,
        })),
        ...(trimmedCity.length >= 2 && !hasSameCity
          ? [
              {
                kind: "location",
                value: trimmedCity,
                source: "answer",
              },
            ]
          : []),
      ];

      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profile?.name || defaultName || "Student",
          email: profile?.email || defaultEmail || null,
          cvText: profile?.cvText ?? "",
          answers: {
            hometown: trimmedCity,
            collegeCity: profile?.answers?.collegeCity ?? "",
            activities: profile?.answers?.activities ?? "",
            interests: profile?.answers?.interests ?? "",
            targetSectors,
          },
          facts: nextFactsPayload,
        }),
      });
      const data = (await res.json()) as {
        facts?: Fact[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Could not save profile.");
        return;
      }
      if (data.facts) {
        setFacts(toChipItems(data.facts));
      }
      setStatus("Saved profile and refreshed matches.");
      router.refresh();
    } catch {
      setError("Could not save profile.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshMatches() {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const res = await fetch("/api/matches/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setError("Could not refresh matches.");
        return;
      }
      setStatus("Matches recomputed.");
      router.refresh();
    } catch {
      setError("Could not refresh matches.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls="profile-editor-popover"
        onClick={() => setOpen((prev) => !prev)}
        className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
      >
        <SlidersHorizontal size={15} weight="bold" aria-hidden="true" />
        <span>Profile &amp; facts ({facts.length})</span>
      </button>

      {open ? (
        <div
          ref={panelRef}
          id="profile-editor-popover"
          role="dialog"
          aria-label="Edit profile and background facts"
          className="clay-card z-40 space-y-5 p-5 max-sm:fixed max-sm:inset-x-4 max-sm:top-24 max-sm:max-h-[75vh] max-sm:overflow-y-auto sm:absolute sm:right-0 sm:mt-2 sm:w-[30rem] sm:max-w-[calc(100vw-2rem)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Profile &amp; what we read</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Edit facts, city, or target sectors to update your matches.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label="Close profile editor"
              className="clay-btn-secondary clay-focus inline-flex h-10 w-10 cursor-pointer items-center justify-center sm:h-8 sm:w-8"
            >
              <X size={13} weight="bold" aria-hidden="true" />
            </button>
          </div>

          {error ? (
            <p role="alert" className="clay-card-soft px-3 py-2 text-xs text-[var(--text-primary)]">
              {error}
            </p>
          ) : null}

          {status ? (
            <p
              role="status"
              aria-live="polite"
              className="clay-chip-sage rounded-xl px-3 py-2 text-xs font-medium"
            >
              {status}
            </p>
          ) : null}

          <div className="space-y-2">
            <label htmlFor="popover-city" className="block text-xs font-semibold">
              City
            </label>
            <input
              id="popover-city"
              type="text"
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="e.g. Bengaluru, Mumbai, Pune"
              className="clay-inset clay-focus min-h-11 w-full px-3.5 py-2 text-base text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold">Target sectors</p>
            <div className="flex flex-wrap gap-1.5">
              {sectors.map((sector) => {
                const selected = targetSectors.includes(sector);
                return (
                  <button
                    key={sector}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleSector(sector)}
                    className={`clay-focus min-h-10 cursor-pointer px-3 py-1.5 text-xs font-semibold sm:min-h-8 sm:py-1 ${
                      selected
                        ? "clay-chip-sage"
                        : "clay-pill text-[var(--text-secondary)]"
                    }`}
                  >
                    {sector}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRefreshMatches()}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-50 sm:min-h-10 sm:py-1.5"
            >
              <ArrowsClockwise size={13} weight="bold" aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSavePreferences()}
              className="clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50 sm:min-h-10 sm:py-1.5"
            >
              <FloppyDisk size={13} weight="bold" aria-hidden="true" />
              <span>Save &amp; refresh</span>
            </button>
          </div>

          <div className="space-y-3 border-t border-[var(--border-clay)] pt-4">
            <p className="text-xs font-semibold">Facts ({facts.length})</p>
            <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {facts.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No facts saved yet. Add one below.
                </p>
              ) : (
                facts.map((fact) => (
                  <FactChip
                    key={fact.id}
                    fact={fact}
                    disabled={busy}
                    onEdit={(id, val) => void handleEditFact(id, val)}
                    onRemove={(id) => void handleRemoveFact(id)}
                  />
                ))
              )}
            </div>

            <form
              onSubmit={(e) => void handleAddFact(e)}
              className="flex flex-wrap items-center gap-2"
            >
              <select
                aria-label="Fact category"
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as FactKind)}
                className="clay-inset clay-focus min-h-11 px-2.5 py-1.5 text-base font-medium text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
              >
                {FACT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {FACT_KIND_META[kind].label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label="New fact value"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Add skill, school, company..."
                className="clay-inset clay-focus min-h-11 min-w-[140px] flex-1 px-3 py-1.5 text-base text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 sm:min-h-10"
              >
                <Plus size={12} weight="bold" aria-hidden="true" />
                <span>Add</span>
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
