"use client";

import {
  ArrowLeft,
  ArrowRight,
  CaretDown,
  CaretUp,
  CheckCircle,
  FileArrowUp,
  Plus,
  Sparkle,
  Trash,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  FACT_KIND_META,
  FactChip,
  type FactChipItem,
} from "@/components/ui/fact-chip";
import {
  FACT_KINDS,
  cleanFactValue,
  extractFromAnswers,
  extractFromText,
} from "@/lib/extract";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "@/lib/sample-cv";
import type { ExtractedFact, FactKind, ProfileAnswers } from "@/lib/types";

interface OnboardingWizardProps {
  sectors: string[];
  defaultName?: string;
  defaultEmail?: string;
}

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function mergeFacts(
  existing: FactChipItem[],
  incoming: ExtractedFact[]
): FactChipItem[] {
  const manualFacts = existing.filter((item) => item.source === "manual");
  const seen = new Set<string>();
  const next: FactChipItem[] = [];

  for (const fact of incoming) {
    const value = cleanFactValue(fact.value);
    if (value.length < 2) continue;
    const key = `${fact.kind}::${value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const matchedExisting = existing.find(
      (item) =>
        item.kind === fact.kind &&
        item.value.toLowerCase() === value.toLowerCase()
    );
    next.push({
      id: matchedExisting?.id ?? makeClientId(),
      kind: fact.kind,
      value,
      source: fact.source,
    });
  }

  for (const fact of manualFacts) {
    const key = `${fact.kind}::${fact.value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(fact);
  }

  return next;
}

function parseCityField(raw: string): { hometown: string; collegeCity: string } {
  const parts = raw
    .split(/[,/;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    hometown: parts[0] ?? "",
    collegeCity: parts[1] ?? "",
  };
}

const STEP_LABELS = [
  { step: 1 as const, label: "Background" },
  { step: 2 as const, label: "Quick questions" },
  { step: 3 as const, label: "Confirm" },
];

export function OnboardingWizard({
  sectors,
  defaultName = "",
  defaultEmail = "",
}: OnboardingWizardProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState(
    defaultName.trim() || defaultEmail.split("@")[0] || "Student"
  );
  const [email, setEmail] = useState(defaultEmail);
  const [cvText, setCvText] = useState("");
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [cvFacts, setCvFacts] = useState<ExtractedFact[]>([]);

  const [cityInput, setCityInput] = useState("");
  const [activities, setActivities] = useState("");
  const [targetSectors, setTargetSectors] = useState<string[]>([]);

  const [facts, setFacts] = useState<FactChipItem[]>([]);
  const [showFactsEditor, setShowFactsEditor] = useState(false);
  const [newFactKind, setNewFactKind] = useState<FactKind>("skill");
  const [newFactValue, setNewFactValue] = useState("");

  const [parsingPdf, setParsingPdf] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handlePdfFile(file: File) {
    setErrorMessage(null);
    setStatusMessage(null);
    setParsingPdf(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/parse-cv", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        text?: string;
        facts?: ExtractedFact[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(data.error?.message ?? "Failed to read PDF file.");
        return;
      }
      setCvText(data.text ?? "");
      setUploadedFileName(file.name);
      setCvFacts(data.facts ?? []);
      setStatusMessage(
        `Read ${file.name} (${data.facts?.length ?? 0} facts detected).`
      );
    } catch {
      setErrorMessage("Could not upload PDF. Try pasting text instead.");
    } finally {
      setParsingPdf(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleTrySample() {
    setErrorMessage(null);
    setUploadedFileName(null);
    setCvText(SAMPLE_CV_TEXT);
    setName((prev) =>
      prev.trim() && prev !== "Student" ? prev : SAMPLE_PROFILE_NAME
    );
    setEmail((prev) => prev.trim() || SAMPLE_PROFILE_EMAIL);
    setCityInput(
      [SAMPLE_ANSWERS.hometown, SAMPLE_ANSWERS.collegeCity]
        .filter(Boolean)
        .join(", ")
    );
    setActivities(SAMPLE_ANSWERS.activities);
    setTargetSectors(SAMPLE_ANSWERS.targetSectors);
    setStatusMessage("Sample CV and answers loaded. Click Continue.");
  }

  async function handleStep1Continue() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (!cvText.trim()) {
      setCvFacts([]);
      setStep(2);
      return;
    }

    setExtracting(true);
    try {
      const res = await fetch("/api/parse-cv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cvText }),
      });
      const data = (await res.json()) as {
        facts?: ExtractedFact[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(data.error?.message ?? "Could not extract CV text.");
        return;
      }
      setCvFacts(data.facts ?? []);
      setStep(2);
    } catch {
      setErrorMessage("Could not process CV text. Please try again.");
    } finally {
      setExtracting(false);
    }
  }

  function buildMergedFactsFromInputs(): FactChipItem[] {
    const parsedCities = parseCityField(cityInput);
    const answersPayload: Partial<ProfileAnswers> = {
      hometown: parsedCities.hometown,
      collegeCity: parsedCities.collegeCity,
      activities,
      targetSectors,
    };
    const answerFacts = extractFromAnswers(answersPayload);
    const activityTextFacts = activities.trim()
      ? extractFromText(activities).map((fact) => ({
          ...fact,
          source: "answer" as const,
        }))
      : [];

    return mergeFacts(facts, [...cvFacts, ...answerFacts, ...activityTextFacts]);
  }

  function handleStep2Continue() {
    setErrorMessage(null);
    setStatusMessage(null);
    setFacts(buildMergedFactsFromInputs());
    setStep(3);
  }

  function handleStep2Skip() {
    setErrorMessage(null);
    setStatusMessage(null);
    setFacts(mergeFacts(facts, cvFacts));
    setStep(3);
  }

  function toggleSector(sector: string) {
    setTargetSectors((prev) =>
      prev.includes(sector)
        ? prev.filter((item) => item !== sector)
        : [...prev, sector]
    );
  }

  function handleEditFact(id: string, nextValue: string) {
    const cleaned = cleanFactValue(nextValue);
    if (cleaned.length < 2) return;
    setFacts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, value: cleaned } : item))
    );
  }

  function handleRemoveFact(id: string) {
    setFacts((prev) => prev.filter((item) => item.id !== id));
  }

  function handleAddFact(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    const cleaned = cleanFactValue(newFactValue);
    if (cleaned.length < 2) {
      setErrorMessage("Enter at least 2 characters for a new fact.");
      return;
    }
    const duplicate = facts.some(
      (item) =>
        item.kind === newFactKind &&
        item.value.toLowerCase() === cleaned.toLowerCase()
    );
    if (duplicate) {
      setErrorMessage(`"${cleaned}" is already listed.`);
      return;
    }
    setFacts((prev) => [
      ...prev,
      {
        id: makeClientId(),
        kind: newFactKind,
        value: cleaned,
        source: "manual",
      },
    ]);
    setNewFactValue("");
  }

  async function handleFinish() {
    setErrorMessage(null);
    setSaving(true);
    try {
      const parsedCities = parseCityField(cityInput);
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || "Student",
          email: email.trim() || null,
          cvText,
          answers: {
            hometown: parsedCities.hometown,
            collegeCity: parsedCities.collegeCity,
            activities: activities.trim(),
            interests: "",
            targetSectors,
          },
          facts: facts.map((item) => ({
            id: item.id,
            kind: item.kind,
            value: item.value,
            source: item.source,
          })),
        }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMessage(data.error?.message ?? "Could not save your profile.");
        setSaving(false);
        return;
      }

      router.push("/matches");
      router.refresh();
    } catch {
      setErrorMessage("Could not save your profile. Please try again.");
      setSaving(false);
    }
  }

  const groupedFacts = FACT_KINDS.map((kind) => ({
    kind,
    meta: FACT_KIND_META[kind],
    items: facts.filter((item) => item.kind === kind),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* 3-step progress indicator */}
      <nav aria-label="Onboarding steps" className="clay-pill flex items-center justify-between gap-2 p-1.5">
        {STEP_LABELS.map((item) => {
          const current = step === item.step;
          const completed = step > item.step;
          return (
            <div
              key={item.step}
              aria-current={current ? "step" : undefined}
              className={`flex flex-1 items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-semibold ${
                current
                  ? "clay-chip-sage"
                  : completed
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
              }`}
            >
              <span className="font-mono">{item.step}.</span>
              <span className="truncate">{item.label}</span>
            </div>
          );
        })}
      </nav>

      {errorMessage ? (
        <div
          role="alert"
          className="clay-card-soft flex items-start gap-3 px-5 py-4 text-sm"
        >
          <WarningCircle
            size={18}
            weight="bold"
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          <p className="text-[var(--text-primary)]">{errorMessage}</p>
        </div>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="clay-chip-sage flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium"
        >
          <CheckCircle size={16} weight="bold" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {step === 1 ? (
        <section className="clay-card space-y-5 p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">
                Add your background
              </h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Drop a PDF, or paste your CV, LinkedIn, or short bio.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTrySample}
                disabled={parsingPdf || extracting}
                className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Sparkle size={14} weight="bold" aria-hidden="true" />
                <span>Try sample</span>
              </button>
              {cvText ? (
                <button
                  type="button"
                  onClick={() => {
                    setCvText("");
                    setUploadedFileName(null);
                    setCvFacts([]);
                  }}
                  aria-label="Clear CV text"
                  className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1 px-3 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                >
                  <Trash size={14} weight="bold" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="wizard-name" className="block text-sm font-semibold">
              Your name
            </label>
            <input
              id="wizard-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rohan Kulkarni"
              className="clay-inset clay-focus w-full px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) void handlePdfFile(dropped);
            }}
            className={`clay-inset flex flex-col items-center justify-center gap-3 px-5 py-6 text-center transition-opacity ${
              isDragging ? "opacity-80" : ""
            }`}
          >
            <span className="clay-chip-lilac inline-flex h-10 w-10 items-center justify-center">
              <FileArrowUp size={20} weight="duotone" aria-hidden="true" />
            </span>
            <p className="text-sm font-medium">
              {parsingPdf
                ? "Reading PDF text..."
                : uploadedFileName
                  ? `Loaded ${uploadedFileName}`
                  : "Drop a PDF resume here or select a file"}
            </p>
            <label
              htmlFor="wizard-pdf-upload"
              className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-xs font-semibold"
            >
              <UploadSimple size={14} weight="bold" aria-hidden="true" />
              <span>{parsingPdf ? "Extracting..." : "Select PDF"}</span>
              <input
                ref={fileInputRef}
                id="wizard-pdf-upload"
                type="file"
                accept=".pdf,application/pdf"
                disabled={parsingPdf}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handlePdfFile(file);
                }}
                className="sr-only"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="wizard-cv-text" className="block text-sm font-semibold">
              CV / LinkedIn / profile text
            </label>
            <textarea
              id="wizard-cv-text"
              rows={6}
              value={cvText}
              onChange={(e) => setCvText(e.target.value)}
              placeholder="Paste your resume, LinkedIn summary, or background notes..."
              className="clay-inset clay-focus w-full resize-y px-4 py-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setStep(2);
              }}
              className="clay-btn-secondary clay-focus cursor-pointer px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Skip
            </button>
            <button
              type="button"
              disabled={parsingPdf || extracting}
              onClick={() => void handleStep1Continue()}
              className="clay-btn-primary clay-focus inline-flex cursor-pointer items-center gap-2 px-6 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              <span>{extracting ? "Reading..." : "Continue"}</span>
              <ArrowRight size={15} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="clay-card space-y-6 p-6 sm:p-8">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Three quick questions
            </h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              All optional. Shared cities and side projects often make the
              warmest intros.
            </p>
          </div>

          <div className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="wizard-city" className="block text-sm font-semibold">
                1. Hometown or college city
              </label>
              <input
                id="wizard-city"
                type="text"
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                placeholder="e.g. Pune, Mumbai or Bengaluru"
                className="clay-inset clay-focus w-full px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="wizard-activities"
                className="block text-sm font-semibold"
              >
                2. What do you spend time on outside class?
              </label>
              <textarea
                id="wizard-activities"
                rows={3}
                value={activities}
                onChange={(e) => setActivities(e.target.value)}
                placeholder="e.g. Open-source CLI tools, robotics club, long-distance running"
                className="clay-inset clay-focus w-full resize-y px-4 py-2.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="space-y-2.5">
              <p className="text-sm font-semibold">
                3. Which kinds of startups?{" "}
                <span className="text-xs font-normal text-[var(--text-muted)]">
                  (optional)
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
                {sectors.map((sector) => {
                  const selected = targetSectors.includes(sector);
                  return (
                    <button
                      key={sector}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleSector(sector)}
                      className={`clay-focus cursor-pointer px-4 py-2 text-xs font-semibold transition-transform hover:-translate-y-0.5 ${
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold"
              >
                <ArrowLeft size={14} weight="bold" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={handleStep2Skip}
                className="clay-btn-secondary clay-focus cursor-pointer px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Skip
              </button>
            </div>

            <button
              type="button"
              onClick={handleStep2Continue}
              className="clay-btn-primary clay-focus inline-flex cursor-pointer items-center gap-2 px-6 py-2.5 text-sm font-semibold"
            >
              <span>Continue</span>
              <ArrowRight size={15} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="clay-card space-y-6 p-6 sm:p-8">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight">
              Confirm what we read
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {facts.length > 0
                ? `We extracted ${facts.length} grounded ${facts.length === 1 ? "fact" : "facts"}${
                    targetSectors.length > 0
                      ? ` and ${targetSectors.length} target ${targetSectors.length === 1 ? "sector" : "sectors"}`
                      : ""
                  }.`
                : "No facts extracted yet — you can add a few manually or continue to browse."}
            </p>
          </div>

          {groupedFacts.length > 0 ? (
            <div className="clay-card-soft flex flex-wrap gap-2 p-4 text-xs">
              {groupedFacts.map(({ kind, meta, items }) => (
                <span
                  key={kind}
                  className={`${meta.chipClass} inline-flex items-center gap-1.5 px-3 py-1 font-medium`}
                >
                  <span>{meta.label}:</span>
                  <span className="font-mono font-semibold">{items.length}</span>
                </span>
              ))}
              {targetSectors.map((sector) => (
                <span
                  key={sector}
                  className="clay-pill inline-flex items-center px-3 py-1 font-medium text-[var(--text-secondary)]"
                >
                  {sector}
                </span>
              ))}
            </div>
          ) : null}

          <div className="space-y-4">
            <button
              type="button"
              aria-expanded={showFactsEditor}
              aria-controls="wizard-facts-editor"
              onClick={() => setShowFactsEditor((prev) => !prev)}
              className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-xs font-semibold"
            >
              <span>Edit what we read</span>
              {showFactsEditor ? (
                <CaretUp size={13} weight="bold" aria-hidden="true" />
              ) : (
                <CaretDown size={13} weight="bold" aria-hidden="true" />
              )}
            </button>

            {showFactsEditor ? (
              <div
                id="wizard-facts-editor"
                className="clay-inset space-y-4 p-4 sm:p-5"
              >
                {facts.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No facts yet. Add a college, company, skill, city, or
                    interest below.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {groupedFacts.map(({ kind, meta, items }) => (
                      <div key={kind} className="space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                          {meta.label}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {items.map((fact) => (
                            <FactChip
                              key={fact.id}
                              fact={fact}
                              disabled={saving}
                              onEdit={handleEditFact}
                              onRemove={handleRemoveFact}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleAddFact}
                  className="flex flex-wrap items-center gap-2 border-t border-[var(--border-clay)] pt-3"
                >
                  <select
                    aria-label="Fact category"
                    value={newFactKind}
                    onChange={(e) => setNewFactKind(e.target.value as FactKind)}
                    className="clay-pill clay-focus px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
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
                    value={newFactValue}
                    onChange={(e) => setNewFactValue(e.target.value)}
                    placeholder="Add school, company, skill, city..."
                    className="clay-pill clay-focus min-w-[160px] flex-1 px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1 px-3.5 py-1.5 text-xs font-semibold"
                  >
                    <Plus size={12} weight="bold" aria-hidden="true" />
                    <span>Add</span>
                  </button>
                </form>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setStep(2)}
              className="clay-btn-secondary clay-focus inline-flex cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:opacity-50"
            >
              <ArrowLeft size={14} weight="bold" aria-hidden="true" />
              <span>Back</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinish()}
              className="clay-btn-primary clay-focus inline-flex cursor-pointer items-center gap-2 px-6 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{saving ? "Saving matches..." : "Show my matches"}</span>
              <ArrowRight size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
