"use client";

import {
  ArrowRight,
  CheckCircle,
  FileArrowUp,
  FileText,
  FloppyDisk,
  MagnifyingGlass,
  Plus,
  Sparkle,
  Trash,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import Link from "next/link";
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
} from "@/lib/extract";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "@/lib/sample-cv";
import type {
  ExtractedFact,
  Fact,
  FactKind,
  FactSource,
  Profile,
  ProfileAnswers,
} from "@/lib/types";

interface BackgroundWorkbenchProps {
  sectors: string[];
  initialProfile: Profile | null;
  initialFacts: Fact[];
  defaultName?: string;
  defaultEmail?: string;
}

type ApiErrorPayload = string | { code?: string; message?: string } | undefined;

function readApiErrorMessage(error: ApiErrorPayload, fallback: string): string {
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && typeof error.message === "string" && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

const EMPTY_ANSWERS: ProfileAnswers = {
  hometown: "",
  collegeCity: "",
  activities: "",
  interests: "",
  targetSectors: [],
};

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

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function mergeExtractedFacts(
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
      persisted: matchedExisting?.persisted ?? false,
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

export function BackgroundWorkbench({
  sectors,
  initialProfile,
  initialFacts,
  defaultName = "",
  defaultEmail = "",
}: BackgroundWorkbenchProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(initialProfile?.name ?? defaultName);
  const [email, setEmail] = useState(initialProfile?.email ?? defaultEmail);
  const [cvText, setCvText] = useState(initialProfile?.cvText ?? "");
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [answers, setAnswers] = useState<ProfileAnswers>(
    initialProfile?.answers ?? {
      ...EMPTY_ANSWERS,
      targetSectors: initialProfile?.targetSectors ?? [],
    }
  );
  const [facts, setFacts] = useState<FactChipItem[]>(() =>
    toChipItems(initialFacts)
  );
  const [hasSavedProfile, setHasSavedProfile] = useState(
    Boolean(initialProfile)
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    initialProfile?.updatedAt ?? null
  );

  const [newFactKind, setNewFactKind] = useState<FactKind>("skill");
  const [newFactValue, setNewFactValue] = useState("");

  const [parsingPdf, setParsingPdf] = useState(false);
  const [readingBackground, setReadingBackground] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [mutatingFact, setMutatingFact] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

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
        error?: ApiErrorPayload;
      };

      if (!res.ok) {
        setErrorMessage(readApiErrorMessage(data.error, "Failed to read PDF file."));
        return;
      }

      const nextText = data.text ?? "";
      setCvText(nextText);
      setUploadedFileName(file.name);

      const answerFacts = extractFromAnswers(answers);
      const merged = mergeExtractedFacts(facts, [
        ...(data.facts ?? []),
        ...answerFacts,
      ]);
      setFacts(merged);
      setStatusMessage(
        `Extracted text from ${file.name} (${merged.length} facts found). The PDF file is not stored.`
      );
    } catch {
      setErrorMessage("Could not upload PDF. Please try pasting your CV text.");
    } finally {
      setParsingPdf(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleTrySample() {
    setErrorMessage(null);
    setStatusMessage(null);
    setUploadedFileName(null);
    setCvText(SAMPLE_CV_TEXT);
    if (!name.trim()) setName(SAMPLE_PROFILE_NAME);
    if (!email.trim()) setEmail(SAMPLE_PROFILE_EMAIL);
    setAnswers((prev) => ({
      hometown: prev.hometown || SAMPLE_ANSWERS.hometown,
      collegeCity: prev.collegeCity || SAMPLE_ANSWERS.collegeCity,
      activities: prev.activities || SAMPLE_ANSWERS.activities,
      interests: prev.interests || SAMPLE_ANSWERS.interests,
      targetSectors:
        prev.targetSectors.length > 0
          ? prev.targetSectors
          : SAMPLE_ANSWERS.targetSectors,
    }));
    setStatusMessage(
      'Loaded fictional sample CV. Click "Read my background" to extract facts.'
    );
  }

  function toggleSector(sector: string) {
    setAnswers((prev) => {
      const exists = prev.targetSectors.includes(sector);
      return {
        ...prev,
        targetSectors: exists
          ? prev.targetSectors.filter((s) => s !== sector)
          : [...prev.targetSectors, sector],
      };
    });
  }

  async function handleReadBackground() {
    setErrorMessage(null);
    setStatusMessage(null);

    const hasCv = cvText.trim().length > 0;
    const answerFacts = extractFromAnswers(answers);

    if (!hasCv && answerFacts.length === 0) {
      setErrorMessage(
        "Upload a PDF, paste CV text, try the sample CV, or fill at least one short answer first."
      );
      return;
    }

    setReadingBackground(true);
    try {
      let cvFacts: ExtractedFact[] = [];
      if (hasCv) {
        const res = await fetch("/api/parse-cv", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: cvText }),
        });
        const data = (await res.json()) as {
          facts?: ExtractedFact[];
          error?: ApiErrorPayload;
        };
        if (!res.ok) {
          setErrorMessage(readApiErrorMessage(data.error, "Failed to read CV text."));
          return;
        }
        cvFacts = data.facts ?? [];
      }

      const merged = mergeExtractedFacts(facts, [...cvFacts, ...answerFacts]);
      setFacts(merged);
      setStatusMessage(
        `Read ${merged.length} background ${
          merged.length === 1 ? "fact" : "facts"
        }. Review, edit, or save below.`
      );
    } catch {
      setErrorMessage("Could not process background text. Please try again.");
    } finally {
      setReadingBackground(false);
    }
  }

  async function handleAddFact(e: React.FormEvent) {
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
      setErrorMessage(`"${cleaned}" is already listed under ${FACT_KIND_META[newFactKind].label}.`);
      return;
    }

    if (hasSavedProfile) {
      setMutatingFact(true);
      try {
        const res = await fetch("/api/profile/facts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "add",
            kind: newFactKind,
            value: cleaned,
            source: "manual" satisfies FactSource,
          }),
        });
        const data = (await res.json()) as { fact?: Fact; error?: ApiErrorPayload };
        if (!res.ok) {
          setErrorMessage(readApiErrorMessage(data.error, "Could not add fact."));
          return;
        }
        if (data.fact) {
          const [savedChip] = toChipItems([data.fact]);
          setFacts((prev) => [...prev, savedChip]);
        }
        setNewFactValue("");
      } catch {
        setErrorMessage("Could not add fact. Try again.");
      } finally {
        setMutatingFact(false);
      }
      return;
    }

    setFacts((prev) => [
      ...prev,
      {
        id: makeClientId(),
        kind: newFactKind,
        value: cleaned,
        source: "manual",
        persisted: false,
      },
    ]);
    setNewFactValue("");
  }

  async function handleEditFact(id: string, nextValue: string) {
    setErrorMessage(null);
    const cleaned = cleanFactValue(nextValue);
    if (cleaned.length < 2) return;

    const target = facts.find((item) => item.id === id);
    if (!target) return;

    if (hasSavedProfile && target.persisted) {
      setMutatingFact(true);
      try {
        const res = await fetch("/api/profile/facts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "edit",
            id,
            kind: target.kind,
            value: cleaned,
          }),
        });
        const data = (await res.json()) as { fact?: Fact; error?: ApiErrorPayload };
        if (!res.ok) {
          setErrorMessage(readApiErrorMessage(data.error, "Could not update fact."));
          return;
        }
        if (data.fact) {
          const [updatedChip] = toChipItems([data.fact]);
          setFacts((prev) =>
            prev.map((item) => (item.id === id ? updatedChip : item))
          );
        }
      } catch {
        setErrorMessage("Could not update fact. Try again.");
      } finally {
        setMutatingFact(false);
      }
      return;
    }

    setFacts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, value: cleaned } : item))
    );
  }

  async function handleRemoveFact(id: string) {
    setErrorMessage(null);
    const target = facts.find((item) => item.id === id);
    if (!target) return;

    if (hasSavedProfile && target.persisted) {
      setMutatingFact(true);
      try {
        const res = await fetch("/api/profile/facts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "remove", id }),
        });
        const data = (await res.json()) as { deletedId?: string; error?: ApiErrorPayload };
        if (!res.ok) {
          setErrorMessage(readApiErrorMessage(data.error, "Could not remove fact."));
          return;
        }
        setFacts((prev) => prev.filter((item) => item.id !== id));
      } catch {
        setErrorMessage("Could not remove fact. Try again.");
      } finally {
        setMutatingFact(false);
      }
      return;
    }

    setFacts((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleSaveProfile() {
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage("Please enter your name before saving.");
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          email: email.trim() || null,
          cvText,
          answers,
          facts: facts.map((item) => ({
            id: item.id,
            kind: item.kind,
            value: item.value,
            source: item.source,
          })),
        }),
      });
      const data = (await res.json()) as {
        profile?: Profile;
        facts?: Fact[];
        error?: ApiErrorPayload;
      };
      if (!res.ok) {
        setErrorMessage(readApiErrorMessage(data.error, "Failed to save background."));
        return;
      }

      if (data.facts) {
        setFacts(toChipItems(data.facts));
      }
      setHasSavedProfile(true);
      setLastSavedAt(data.profile?.updatedAt ?? new Date().toISOString());
      setStatusMessage("Background saved locally. Ready to find overlapping founders.");
    } catch {
      setErrorMessage("Could not save background. Please try again.");
    } finally {
      setSavingProfile(false);
    }
  }

  const groupedFacts = FACT_KINDS.map((kind) => ({
    kind,
    meta: FACT_KIND_META[kind],
    items: facts.filter((item) => item.kind === kind),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="space-y-6">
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
          className="clay-chip-sage flex items-center gap-2.5 rounded-2xl px-5 py-3 text-sm font-medium"
        >
          <CheckCircle size={17} weight="bold" aria-hidden="true" className="shrink-0" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {/* Step 1: Identity + CV PDF / Paste */}
      <section className="clay-card space-y-6 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="clay-chip-lilac inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
              <FileText size={13} weight="bold" aria-hidden="true" />
              <span>Step 1 · Your CV</span>
            </span>
            <h2 className="mt-2 text-lg font-semibold">
              Upload a PDF or paste your resume text
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTrySample}
              disabled={parsingPdf || readingBackground}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50 sm:min-h-10"
            >
              <Sparkle size={14} weight="bold" aria-hidden="true" />
              <span>Try sample CV</span>
            </button>
            {cvText ? (
              <button
                type="button"
                onClick={() => {
                  setCvText("");
                  setUploadedFileName(null);
                }}
                className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] sm:min-h-10"
              >
                <Trash size={14} weight="bold" aria-hidden="true" />
                <span>Clear CV</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="profile-name" className="block text-sm font-semibold">
              Your name
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rohan Kulkarni"
              className="clay-inset clay-focus min-h-11 w-full px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-email" className="block text-sm font-semibold">
              Email <span className="text-xs font-normal text-[var(--text-muted)]">(optional, demo only)</span>
            </label>
            <input
              id="profile-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="clay-inset clay-focus min-h-11 w-full px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </div>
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
            if (dropped) {
              void handlePdfFile(dropped);
            }
          }}
          className={`clay-inset flex flex-col items-center justify-center gap-3 px-6 py-7 text-center transition-opacity ${
            isDragging ? "opacity-80" : ""
          }`}
        >
          <span className="clay-chip-lilac inline-flex h-11 w-11 items-center justify-center">
            <FileArrowUp size={22} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-medium">
              {parsingPdf
                ? "Reading PDF text..."
                : uploadedFileName
                  ? `Loaded text from ${uploadedFileName}`
                  : "Drop a PDF resume here or choose a file"}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              PDF up to 4 MB. Text is extracted in memory — your PDF file is never stored.
            </p>
          </div>
          <button
            type="button"
            disabled={parsingPdf}
            onClick={() => fileInputRef.current?.click()}
            className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10 sm:py-2"
          >
            <UploadSimple size={14} weight="bold" aria-hidden="true" />
            <span>{parsingPdf ? "Extracting..." : "Select PDF"}</span>
          </button>
          <input
            ref={fileInputRef}
            id="cv-pdf-upload"
            type="file"
            accept=".pdf,application/pdf"
            disabled={parsingPdf}
            aria-label="Upload PDF resume"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handlePdfFile(file);
              }
            }}
            className="hidden text-base"
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="cv-text-input" className="block text-sm font-semibold">
            CV plain text
          </label>
          <textarea
            id="cv-text-input"
            rows={8}
            value={cvText}
            onChange={(e) => setCvText(e.target.value)}
            placeholder="Paste your resume or CV text here (education, internships, projects, skills, interests)..."
            className="clay-inset clay-focus w-full resize-y px-4 py-3 font-mono text-base leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
          />
        </div>
      </section>

      {/* Step 2: Short answers + Target sectors */}
      <section className="clay-card space-y-6 p-6 sm:p-8">
        <div>
          <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
            <span>Step 2 · Quick context</span>
          </span>
          <h2 className="mt-2 text-lg font-semibold">
            A few short notes beyond your CV
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Shared hometowns, college cities, and side interests often make the best cold-email openers.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="answer-hometown" className="block text-sm font-semibold">
              Hometown
            </label>
            <input
              id="answer-hometown"
              type="text"
              value={answers.hometown}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, hometown: e.target.value }))
              }
              placeholder="e.g. Jaipur, Pune, Kochi"
              className="clay-inset clay-focus min-h-11 w-full px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="answer-college-city" className="block text-sm font-semibold">
              College city
            </label>
            <input
              id="answer-college-city"
              type="text"
              value={answers.collegeCity}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, collegeCity: e.target.value }))
              }
              placeholder="e.g. Mumbai, Chennai, Pilani"
              className="clay-inset clay-focus min-h-11 w-full px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="answer-activities" className="block text-sm font-semibold">
              What you spend time on outside classes
            </label>
            <textarea
              id="answer-activities"
              rows={3}
              value={answers.activities}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, activities: e.target.value }))
              }
              placeholder="e.g. Open-source CLI tools, college robotics club, writing tech teardowns"
              className="clay-inset clay-focus w-full resize-y px-4 py-2.5 text-base leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="answer-interests" className="block text-sm font-semibold">
              Interests
            </label>
            <textarea
              id="answer-interests"
              rows={3}
              value={answers.interests}
              onChange={(e) =>
                setAnswers((prev) => ({ ...prev, interests: e.target.value }))
              }
              placeholder="e.g. UPI infrastructure, developer tools and marathon running"
              className="clay-inset clay-focus w-full resize-y px-4 py-2.5 text-base leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
            <p className="text-[11px] text-[var(--text-muted)]">
              Separate items with commas, new lines, or &ldquo;and&rdquo;.
            </p>
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-sm font-semibold">
            What kind of startups do you want?
          </p>
          <div className="flex flex-wrap gap-2">
            {sectors.map((sector) => {
              const selected = answers.targetSectors.includes(sector);
              return (
                <button
                  key={sector}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleSector(sector)}
                  className={`clay-focus min-h-10 cursor-pointer px-4 py-2 text-xs font-semibold ${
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

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <p className="text-xs text-[var(--text-muted)]">
            100% rule-based local extraction — no external AI APIs or network calls.
          </p>
          <button
            type="button"
            onClick={() => void handleReadBackground()}
            disabled={readingBackground || parsingPdf}
            className="clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
            <span>
              {readingBackground ? "Reading background..." : "Read my background"}
            </span>
          </button>
        </div>
      </section>

      {/* What we read panel */}
      <section className="clay-card space-y-6 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">What we read</h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Click any chip to edit inline, remove what doesn&apos;t fit, or add missing facts.
            </p>
          </div>
          <span className="clay-pill px-3 py-1 text-xs font-semibold text-[var(--text-secondary)]">
            {facts.length} {facts.length === 1 ? "fact" : "facts"}
          </span>
        </div>

        {facts.length === 0 ? (
          <div className="clay-inset px-6 py-8 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No background facts extracted yet
            </p>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              Upload a PDF, paste CV text, or click &ldquo;Try sample CV&rdquo; above, then press{" "}
              <span className="font-semibold">Read my background</span>.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {groupedFacts.map(({ kind, meta, items }) => {
              const Icon = meta.icon;
              return (
                <div key={kind} className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    <Icon size={14} weight="bold" aria-hidden="true" />
                    <span>{meta.label}</span>
                    <span>({items.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {items.map((fact) => (
                      <FactChip
                        key={fact.id}
                        fact={fact}
                        disabled={mutatingFact || savingProfile}
                        onEdit={(id, nextVal) => void handleEditFact(id, nextVal)}
                        onRemove={(id) => void handleRemoveFact(id)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <form
          onSubmit={(e) => void handleAddFact(e)}
          className="clay-card-soft flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
        >
          <label htmlFor="add-fact-kind" className="sr-only">
            Fact kind
          </label>
          <select
            id="add-fact-kind"
            value={newFactKind}
            onChange={(e) => setNewFactKind(e.target.value as FactKind)}
            className="clay-inset clay-focus min-h-11 px-3.5 py-2 text-base font-semibold text-[var(--text-primary)] sm:min-h-10 sm:w-44 sm:text-xs"
          >
            {FACT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {FACT_KIND_META[kind].label}
              </option>
            ))}
          </select>

          <label htmlFor="add-fact-value" className="sr-only">
            Add a fact
          </label>
          <input
            id="add-fact-value"
            type="text"
            value={newFactValue}
            onChange={(e) => setNewFactValue(e.target.value)}
            placeholder="Add a fact manually (e.g. IIT Madras, Rust, Payments)..."
            className="clay-inset clay-focus min-h-11 flex-1 px-4 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:min-h-10 sm:text-sm"
          />

          <button
            type="submit"
            disabled={mutatingFact || savingProfile}
            className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50 sm:min-h-10"
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            <span>Add fact</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-clay)] pt-5">
          <div className="text-xs text-[var(--text-muted)]">
            {lastSavedAt ? (
              <span>
                Last saved:{" "}
                {new Date(lastSavedAt).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            ) : (
              <span>Not saved yet — save to persist across reloads.</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSaveProfile()}
              disabled={savingProfile || parsingPdf || readingBackground}
              className="clay-btn-primary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FloppyDisk size={16} weight="bold" aria-hidden="true" />
              <span>{savingProfile ? "Saving..." : "Save background"}</span>
            </button>

            {hasSavedProfile ? (
              <Link
                href="/people"
                className="clay-chip-sage clay-focus inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm font-semibold"
              >
                <span>See who to contact</span>
                <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
