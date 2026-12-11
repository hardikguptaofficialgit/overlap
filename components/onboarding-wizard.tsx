"use client";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Cpu,
  Feather,
  FileArrowUp,
  Plus,
  Sparkle,
  Trash,
  UploadSimple,
  UsersThree,
  WarningCircle,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  FACT_KIND_META,
  FactChip,
  type FactChipItem,
} from "@/components/ui/fact-chip";
import { MATCH_REASON_META } from "@/components/ui/overlap-chip";
import type { CvExtractEngine } from "@/lib/ai/extract-cv";
import {
  cleanFactValue,
  extractFromAnswers,
  extractFromText,
} from "@/lib/extract";
import type { MatchPreviewItem } from "@/lib/matches-preview";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "@/lib/sample-cv";
import type {
  DraftTone,
  ExtractedFact,
  FactKind,
  PreferredStage,
  ProfileAnswers,
} from "@/lib/types";

interface OnboardingWizardProps {
  sectors: string[];
  defaultName?: string;
  defaultEmail?: string;
}

const TARGET_ROLE_OPTIONS = [
  "backend",
  "frontend",
  "full-stack",
  "ai/ml",
  "product",
  "design",
] as const;

const STAGE_OPTIONS: Array<{ id: PreferredStage; label: string; hint: string }> = [
  { id: "early", label: "early", hint: "seed / series a" },
  { id: "growth", label: "growth", hint: "series b / c" },
  { id: "late", label: "late", hint: "series d+ / public" },
];

const CITY_OR_REMOTE_OPTIONS = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
  "Remote",
] as const;

const TONE_OPTIONS: Array<{ id: DraftTone; label: string; hint: string }> = [
  { id: "short", label: "short", hint: "3-4 lines" },
  { id: "warm", label: "warm", hint: "friendly" },
  { id: "bold", label: "bold", hint: "direct" },
];

const WIZARD_FACT_GROUPS: Array<{ kind: FactKind; label: string }> = [
  { kind: "education", label: "college" },
  { kind: "company", label: "companies" },
  { kind: "skill", label: "skills" },
  { kind: "location", label: "city" },
  { kind: "interest", label: "interests" },
  { kind: "other", label: "other" },
];

const STEP_LABELS = [
  { step: 1 as const, label: "cv" },
  { step: 2 as const, label: "preferences" },
  { step: 3 as const, label: "confirm" },
];

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractFirstName(raw: string): string {
  const cleaned = raw.replace(/\(.*?\)/g, "").trim();
  if (!cleaned || cleaned.toLowerCase() === "student") return "";
  return cleaned.split(/\s+/)[0] ?? "";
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

function EngineBadge({ engine }: { engine: CvExtractEngine }) {
  return (
    <span
      className="clay-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
      title="Extraction engine"
    >
      {engine === "gemini" ? (
        <Sparkle size={12} weight="bold" aria-hidden="true" />
      ) : engine === "meta" ? (
        <Feather size={12} weight="bold" aria-hidden="true" />
      ) : (
        <Cpu size={12} weight="bold" aria-hidden="true" />
      )}
      <span>
        {engine === "gemini"
          ? "Gemini"
          : engine === "meta"
            ? "Meta Muse"
            : "Rules"}
      </span>
    </span>
  );
}

export function OnboardingWizard({
  sectors,
  defaultName = "",
  defaultEmail = "",
}: OnboardingWizardProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wizardTopRef = useRef<HTMLDivElement | null>(null);
  const prevStepRef = useRef<1 | 2 | 3>(1);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState(
    defaultName.trim() || defaultEmail.split("@")[0] || ""
  );
  const [aiName, setAiName] = useState<string | null>(null);
  const [nameEdited, setNameEdited] = useState(false);
  const [email, setEmail] = useState(defaultEmail);
  const [cvText, setCvText] = useState("");
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [extractEngine, setExtractEngine] = useState<CvExtractEngine | null>(
    null
  );

  const [cityInput, setCityInput] = useState("");
  const [activities, setActivities] = useState("");
  const [targetRoles, setTargetRoles] = useState<string[]>([]);
  const [targetSectors, setTargetSectors] = useState<string[]>([]);
  const [preferredStage, setPreferredStage] = useState<PreferredStage | "">("");
  const [workMode, setWorkMode] = useState("");
  const [preferredTone, setPreferredTone] = useState<DraftTone>("short");

  const [facts, setFacts] = useState<FactChipItem[]>([]);
  const [newFactKind, setNewFactKind] = useState<FactKind>("skill");
  const [newFactValue, setNewFactValue] = useState("");

  const [parsingPdf, setParsingPdf] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [previewMatches, setPreviewMatches] = useState<MatchPreviewItem[]>([]);
  const [previewTotal, setPreviewTotal] = useState(0);
  const [settledPreviewKey, setSettledPreviewKey] = useState("");

  const firstName = useMemo(() => {
    const candidate = aiName || (nameEdited ? name : "") || defaultName || name;
    return extractFirstName(candidate);
  }, [aiName, defaultName, name, nameEdited]);

  const effectivePreviewFacts = useMemo(() => {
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

    const combined: Array<{ kind: FactKind; value: string; source: string }> =
      facts.map((f) => ({ kind: f.kind, value: f.value, source: f.source }));

    for (const extra of [...answerFacts, ...activityTextFacts]) {
      const dup = combined.some(
        (item) =>
          item.kind === extra.kind &&
          item.value.toLowerCase() === extra.value.toLowerCase()
      );
      if (!dup) {
        combined.push(extra);
      }
    }

    if (
      workMode.trim().length >= 2 &&
      workMode.trim().toLowerCase() !== "remote" &&
      !combined.some(
        (item) =>
          item.kind === "location" &&
          item.value.toLowerCase() === workMode.trim().toLowerCase()
      )
    ) {
      combined.push({
        kind: "location",
        value: workMode.trim(),
        source: "answer",
      });
    }

    return combined;
  }, [activities, cityInput, facts, targetSectors, workMode]);

  const hasPreviewInputs =
    effectivePreviewFacts.length > 0 || targetSectors.length > 0;

  const previewKey = useMemo(
    () =>
      JSON.stringify({
        facts: effectivePreviewFacts,
        targetSectors,
        preferredStage,
        workMode,
      }),
    [effectivePreviewFacts, preferredStage, targetSectors, workMode]
  );

  const previewLoading =
    step > 1 && hasPreviewInputs && settledPreviewKey !== previewKey;

  useEffect(() => {
    if (prevStepRef.current !== step) {
      prevStepRef.current = step;
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [step]);

  useEffect(() => {
    if (step === 1 || !hasPreviewInputs) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/matches/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: previewKey,
        });
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setSettledPreviewKey(previewKey);
          }
          return;
        }
        const data = (await res.json()) as {
          matches?: MatchPreviewItem[];
          totalMatches?: number;
        };
        if (!controller.signal.aborted) {
          setPreviewMatches(data.matches ?? []);
          setPreviewTotal(data.totalMatches ?? 0);
          setSettledPreviewKey(previewKey);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSettledPreviewKey(previewKey);
        }
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [hasPreviewInputs, previewKey, step]);

  function applyExtractionResult(data: {
    facts?: ExtractedFact[];
    engine?: CvExtractEngine;
    name?: string | null;
  }) {
    const incomingFacts = data.facts ?? [];
    setFacts((prev) => mergeFacts(prev, incomingFacts));
    setExtractEngine(data.engine ?? "rules");
    if (data.name && data.name.trim()) {
      setAiName(data.name.trim());
      if (!nameEdited) {
        setName(data.name.trim());
      }
    }
  }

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
        engine?: CvExtractEngine;
        name?: string | null;
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(data.error?.message ?? "failed to read pdf file.");
        return;
      }
      setCvText(data.text ?? "");
      setUploadedFileName(file.name);
      applyExtractionResult(data);
      setStatusMessage(
        `read ${file.name} (${data.facts?.length ?? 0} facts found).`
      );
    } catch {
      setErrorMessage("could not upload pdf. try pasting your cv text.");
    } finally {
      setParsingPdf(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleUseSampleCv() {
    setErrorMessage(null);
    setUploadedFileName(null);
    setCvText(SAMPLE_CV_TEXT);
    if (!nameEdited && (!name.trim() || name.trim().toLowerCase() === "student")) {
      setName(SAMPLE_PROFILE_NAME);
    }
    setEmail((prev) => prev.trim() || SAMPLE_PROFILE_EMAIL);
    setCityInput(
      [SAMPLE_ANSWERS.hometown, SAMPLE_ANSWERS.collegeCity]
        .filter(Boolean)
        .join(", ")
    );
    setActivities(SAMPLE_ANSWERS.activities);
    setTargetSectors(SAMPLE_ANSWERS.targetSectors);
    setTargetRoles(["backend", "full-stack"]);
    setPreferredStage("early");
    setWorkMode("Mumbai");
    const sampleFacts = extractFromText(SAMPLE_CV_TEXT);
    setFacts(mergeFacts([], sampleFacts));
    setExtractEngine("rules");
    setStatusMessage("sample cv loaded. click continue to review.");
  }

  async function handleStep1Continue() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (!cvText.trim()) {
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
        engine?: CvExtractEngine;
        name?: string | null;
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(data.error?.message ?? "could not read cv text.");
        return;
      }
      applyExtractionResult(data);
      setStep(2);
    } catch {
      setErrorMessage("could not process cv text. please try again.");
    } finally {
      setExtracting(false);
    }
  }

  function syncAnswerFactsIntoState() {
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
    const extraLocation: ExtractedFact[] =
      workMode.trim().length >= 2 &&
      workMode.trim().toLowerCase() !== "remote"
        ? [{ kind: "location", value: workMode.trim(), source: "answer" }]
        : [];

    setFacts((prev) =>
      mergeFacts(prev, [
        ...prev.filter((f) => f.source === "cv").map((f) => ({
          kind: f.kind,
          value: f.value,
          source: "cv" as const,
        })),
        ...answerFacts,
        ...activityTextFacts,
        ...extraLocation,
      ])
    );
  }

  function handleStep2Continue() {
    setErrorMessage(null);
    setStatusMessage(null);
    syncAnswerFactsIntoState();
    setStep(3);
  }

  function handleStep2Skip() {
    setErrorMessage(null);
    setStatusMessage(null);
    setStep(3);
  }

  function toggleArrayValue(
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    value: string
  ) {
    setter((prev) =>
      prev.includes(value)
        ? prev.filter((item) => item !== value)
        : [...prev, value]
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
      setErrorMessage("enter at least 2 characters.");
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
          name: name.trim() || defaultName.trim() || "Student",
          email: email.trim() || null,
          cvText,
          answers: {
            hometown: parsedCities.hometown,
            collegeCity: parsedCities.collegeCity,
            activities: activities.trim(),
            interests: "",
            targetSectors,
          },
          preferences: {
            targetRoles,
            preferredStage,
            workMode: workMode.trim(),
            preferredTone,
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
        setErrorMessage(data.error?.message ?? "could not save your profile.");
        setSaving(false);
        return;
      }

      router.push("/matches");
      router.refresh();
    } catch {
      setErrorMessage("could not save your profile. please try again.");
      setSaving(false);
    }
  }

  const groupedFacts = WIZARD_FACT_GROUPS.map((group) => ({
    ...group,
    meta: FACT_KIND_META[group.kind],
    items: facts.filter((item) => item.kind === group.kind),
  })).filter((group) => group.items.length > 0);

  const factsEditorBlock = (
    <div className="clay-inset space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          here&apos;s what i found about you
        </p>
        {extractEngine ? <EngineBadge engine={extractEngine} /> : null}
      </div>

      {facts.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">
          no facts yet. add your college, company, skill, city, or interest
          below.
        </p>
      ) : (
        <div className="space-y-3">
          {groupedFacts.map(({ kind, label, items }) => (
            <div key={kind} className="space-y-1.5">
              <p className="text-[11px] font-semibold lowercase tracking-wide text-[var(--text-muted)]">
                {label}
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
        className="flex flex-col gap-2 border-t border-[var(--border-clay)] pt-3 sm:flex-row sm:flex-wrap sm:items-center"
      >
        <select
          aria-label="Fact category"
          value={newFactKind}
          onChange={(e) => setNewFactKind(e.target.value as FactKind)}
          className="clay-pill clay-focus min-h-11 w-full px-3.5 py-2 text-base font-medium text-[var(--text-primary)] sm:min-h-10 sm:w-auto sm:text-xs"
        >
          {WIZARD_FACT_GROUPS.map((group) => (
            <option key={group.kind} value={group.kind}>
              {group.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label="New fact value"
          value={newFactValue}
          onChange={(e) => setNewFactValue(e.target.value)}
          placeholder="add college, company, skill, city..."
          className="clay-pill clay-focus min-h-11 min-w-0 w-full flex-1 px-3.5 py-2 text-base text-[var(--text-primary)] sm:min-h-10 sm:w-auto sm:text-xs"
        />
        <button
          type="submit"
          className="clay-btn-secondary clay-focus inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold sm:min-h-10 sm:w-auto"
        >
          <Plus size={13} weight="bold" aria-hidden="true" />
          <span>add</span>
        </button>
      </form>
    </div>
  );

  const livePreviewCard = (
    <aside
      aria-label="Live founder match preview"
      className="clay-card min-w-0 space-y-4 p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="clay-chip-sage inline-flex h-7 w-7 items-center justify-center">
            <UsersThree size={15} weight="bold" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-sm font-semibold lowercase">
              top 3 match preview
            </h3>
            <p className="text-[11px] text-[var(--text-muted)] lowercase">
              {hasPreviewInputs && previewTotal > 0
                ? `${previewTotal} founders overlap so far`
                : "updates as you answer"}
            </p>
          </div>
        </div>
      </div>

      {previewLoading ? (
        <div
          className="space-y-3"
          role="status"
          aria-live="polite"
          aria-label="Updating match preview"
        >
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="clay-card-soft space-y-2 p-3.5">
              <div className="clay-inset h-3.5 w-32" />
              <div className="clay-inset h-3 w-24" />
              <div className="flex gap-1.5 pt-1">
                <div className="clay-inset h-5 w-20 rounded-full" />
                <div className="clay-inset h-5 w-20 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      ) : hasPreviewInputs && previewMatches.length > 0 ? (
        <div className="space-y-3">
          {previewMatches.map((item) => (
            <div
              key={item.personId}
              className="clay-card-soft space-y-2 p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {item.personName}
                  </p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    {item.companyName} · {item.companySector}
                  </p>
                </div>
                <span className="clay-pill shrink-0 px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                  {item.score}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {item.chips.slice(0, 2).map((reason, idx) => {
                  const meta = MATCH_REASON_META[reason.kind];
                  const Icon = meta.icon;
                  return (
                    <span
                      key={`${reason.kind}-${idx}`}
                      className={`${meta.chipClass} inline-flex max-w-full items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium`}
                    >
                      <Icon
                        size={11}
                        weight="bold"
                        aria-hidden="true"
                        className="shrink-0"
                      />
                      <span className="truncate">{reason.label}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="clay-inset px-4 py-5 text-center text-xs text-[var(--text-muted)] lowercase">
          add a college, skill, city, or sector to preview matching founders.
        </div>
      )}
    </aside>
  );

  const progressPercent = Math.round((step / 3) * 100);

  return (
    <div
      ref={wizardTopRef}
      className="mx-auto max-w-4xl space-y-6 scroll-mt-32 md:scroll-mt-24"
    >
      {/* Greeting + Step Progress Bar */}
      <div className="mx-auto max-w-2xl space-y-3">
        {firstName ? (
          <p
            aria-live="polite"
            className="text-center text-base font-semibold text-[var(--text-primary)]"
          >
            hey {firstName}
          </p>
        ) : null}

        <div className="space-y-2">
          <nav
            aria-label="Onboarding steps"
            className="clay-pill flex items-center justify-between gap-2 p-1.5"
          >
            {STEP_LABELS.map((item) => {
              const current = step === item.step;
              const completed = step > item.step;
              return (
                <div
                  key={item.step}
                  aria-current={current ? "step" : undefined}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold lowercase ${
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

          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            aria-label="Onboarding progress"
            className="clay-inset h-2 w-full overflow-hidden rounded-full p-0.5"
          >
            <div
              className="h-full rounded-full bg-[var(--text-primary)] transition-[width] duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="clay-card-soft mx-auto flex max-w-2xl items-start gap-3 px-5 py-4 text-sm"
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
          className="clay-chip-sage mx-auto flex max-w-2xl items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium"
        >
          <CheckCircle size={16} weight="bold" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {step === 1 ? (
        <section className="clay-card mx-auto max-w-2xl space-y-5 p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight lowercase">
                add your cv or bio
              </h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)] lowercase">
                drop a pdf, paste text, or load a sample cv.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUseSampleCv}
                disabled={parsingPdf || extracting}
                className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold lowercase disabled:opacity-50 sm:min-h-10"
              >
                <Sparkle size={14} weight="bold" aria-hidden="true" />
                <span>use a sample cv</span>
              </button>
              {cvText ? (
                <button
                  type="button"
                  onClick={() => {
                    setCvText("");
                    setUploadedFileName(null);
                    setFacts([]);
                    setExtractEngine(null);
                  }}
                  aria-label="Clear CV text"
                  className="clay-btn-secondary clay-focus inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] sm:min-h-10 sm:min-w-10"
                >
                  <Trash size={14} weight="bold" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="wizard-name"
              className="block text-sm font-semibold lowercase"
            >
              your name
            </label>
            <input
              id="wizard-name"
              type="text"
              value={name}
              onChange={(e) => {
                setNameEdited(true);
                setName(e.target.value);
              }}
              placeholder="e.g. Rohan Kulkarni"
              className="clay-inset clay-focus min-h-11 w-full px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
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
            <p className="text-sm font-medium lowercase">
              {parsingPdf
                ? "reading pdf text..."
                : uploadedFileName
                  ? `loaded ${uploadedFileName}`
                  : "drop a pdf resume here or pick a file"}
            </p>
            <button
              type="button"
              disabled={parsingPdf}
              onClick={() => fileInputRef.current?.click()}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2.5 text-xs font-semibold lowercase disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
            >
              <UploadSimple size={14} weight="bold" aria-hidden="true" />
              <span>{parsingPdf ? "reading..." : "select pdf"}</span>
            </button>
            <input
              ref={fileInputRef}
              id="wizard-pdf-upload"
              type="file"
              accept=".pdf,application/pdf"
              disabled={parsingPdf}
              aria-label="Upload PDF resume"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handlePdfFile(file);
              }}
              className="hidden text-base"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="wizard-cv-text"
              className="block text-sm font-semibold lowercase"
            >
              cv / linkedin / short bio
            </label>
            <textarea
              id="wizard-cv-text"
              rows={6}
              value={cvText}
              onChange={(e) => setCvText(e.target.value)}
              placeholder="paste your resume, linkedin summary, or background notes..."
              className="clay-inset clay-focus w-full resize-y px-4 py-3 font-mono text-base leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </div>

          <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setStep(2);
              }}
              className="clay-btn-secondary clay-focus inline-flex min-h-11 w-full cursor-pointer items-center justify-center px-4 py-2.5 text-xs font-semibold lowercase text-[var(--text-secondary)] sm:min-h-10 sm:w-auto"
            >
              skip
            </button>
            <button
              type="button"
              disabled={parsingPdf || extracting}
              onClick={() => void handleStep1Continue()}
              className="clay-btn-primary clay-focus inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold lowercase disabled:opacity-50 sm:w-auto"
            >
              <span>{extracting ? "extracting..." : "continue"}</span>
              <ArrowRight size={15} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="clay-card min-w-0 space-y-6 p-5 sm:p-7">
            {factsEditorBlock}

            <div className="space-y-5 border-t border-[var(--border-clay)] pt-5">
              <div>
                <h2 className="text-lg font-semibold tracking-tight lowercase">
                  quick choices
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)] lowercase">
                  all optional — tap pills to shape your matches and drafts.
                </p>
              </div>

              {/* Target roles */}
              <div className="space-y-2">
                <p className="text-xs font-semibold lowercase text-[var(--text-primary)]">
                  target roles
                </p>
                <div className="flex flex-wrap gap-2">
                  {TARGET_ROLE_OPTIONS.map((role) => {
                    const selected = targetRoles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleArrayValue(setTargetRoles, role)}
                        className={`clay-focus inline-flex min-h-11 cursor-pointer items-center justify-center px-3.5 py-2 text-xs font-semibold lowercase sm:min-h-10 ${
                          selected
                            ? "clay-chip-lilac"
                            : "clay-pill text-[var(--text-secondary)]"
                        }`}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sectors */}
              <div className="space-y-2">
                <p className="text-xs font-semibold lowercase text-[var(--text-primary)]">
                  sectors
                </p>
                <div className="flex flex-wrap gap-2">
                  {sectors.map((sector) => {
                    const selected = targetSectors.includes(sector);
                    return (
                      <button
                        key={sector}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleArrayValue(setTargetSectors, sector)}
                        className={`clay-focus inline-flex min-h-11 cursor-pointer items-center justify-center px-3.5 py-2 text-xs font-semibold sm:min-h-10 ${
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

              {/* Stage */}
              <div className="space-y-2">
                <p className="text-xs font-semibold lowercase text-[var(--text-primary)]">
                  stage
                </p>
                <div className="flex flex-wrap gap-2">
                  {STAGE_OPTIONS.map((opt) => {
                    const selected = preferredStage === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setPreferredStage((prev) =>
                            prev === opt.id ? "" : opt.id
                          )
                        }
                        className={`clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold lowercase sm:min-h-10 ${
                          selected
                            ? "clay-chip-sky"
                            : "clay-pill text-[var(--text-secondary)]"
                        }`}
                      >
                        <span>{opt.label}</span>
                        <span className="text-[10px] font-normal opacity-75">
                          {opt.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* City or remote */}
              <div className="space-y-2">
                <p className="text-xs font-semibold lowercase text-[var(--text-primary)]">
                  city or remote
                </p>
                <div className="flex flex-wrap gap-2">
                  {CITY_OR_REMOTE_OPTIONS.map((city) => {
                    const selected = workMode === city;
                    return (
                      <button
                        key={city}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setWorkMode((prev) => (prev === city ? "" : city))
                        }
                        className={`clay-focus inline-flex min-h-11 cursor-pointer items-center justify-center px-3.5 py-2 text-xs font-semibold sm:min-h-10 ${
                          selected
                            ? "clay-chip-butter"
                            : "clay-pill text-[var(--text-secondary)]"
                        }`}
                      >
                        {city}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="wizard-city"
                  type="text"
                  aria-label="Hometown or college city"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                  placeholder="or type hometown / college city (e.g. Jaipur, Pilani)"
                  className="clay-inset clay-focus min-h-11 w-full px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
                />
              </div>

              {/* Preferred tone */}
              <div className="space-y-2">
                <p className="text-xs font-semibold lowercase text-[var(--text-primary)]">
                  preferred cold email tone
                </p>
                <div className="flex flex-wrap gap-2">
                  {TONE_OPTIONS.map((opt) => {
                    const selected = preferredTone === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setPreferredTone(opt.id)}
                        className={`clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold lowercase sm:min-h-10 ${
                          selected
                            ? "clay-chip-peach"
                            : "clay-pill text-[var(--text-secondary)]"
                        }`}
                      >
                        <span>{opt.label}</span>
                        <span className="text-[10px] font-normal opacity-75">
                          {opt.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Outside class / side projects */}
              <div className="space-y-1.5">
                <label
                  htmlFor="wizard-activities"
                  className="block text-xs font-semibold lowercase text-[var(--text-primary)]"
                >
                  side projects or interests
                </label>
                <input
                  id="wizard-activities"
                  type="text"
                  value={activities}
                  onChange={(e) => setActivities(e.target.value)}
                  placeholder="e.g. open-source cli tools, marathon running"
                  className="clay-inset clay-focus min-h-11 w-full px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="clay-btn-secondary clay-focus inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold lowercase sm:min-h-10 sm:flex-initial"
                >
                  <ArrowLeft size={14} weight="bold" aria-hidden="true" />
                  <span>back</span>
                </button>
                <button
                  type="button"
                  onClick={handleStep2Skip}
                  className="clay-btn-secondary clay-focus inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center px-4 py-2.5 text-xs font-semibold lowercase text-[var(--text-secondary)] sm:min-h-10 sm:flex-initial"
                >
                  skip
                </button>
              </div>

              <button
                type="button"
                onClick={handleStep2Continue}
                className="clay-btn-primary clay-focus inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold lowercase sm:w-auto"
              >
                <span>continue</span>
                <ArrowRight size={15} weight="bold" aria-hidden="true" />
              </button>
            </div>
          </section>

          <div className="min-w-0 lg:sticky lg:top-24">{livePreviewCard}</div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="clay-card min-w-0 space-y-6 p-5 sm:p-7">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold tracking-tight lowercase">
                confirm and see your matches
              </h2>
              <p className="text-sm text-[var(--text-secondary)] lowercase">
                {facts.length > 0
                  ? `${facts.length} grounded ${facts.length === 1 ? "fact" : "facts"} ready for matching.`
                  : "no facts added yet — you can add some below or browse all startups."}
              </p>
            </div>

            {factsEditorBlock}

            {(targetRoles.length > 0 ||
              targetSectors.length > 0 ||
              preferredStage ||
              workMode ||
              preferredTone) ? (
              <div className="clay-card-soft space-y-2.5 p-4 text-xs">
                <p className="font-semibold lowercase text-[var(--text-primary)]">
                  your preferences
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {targetRoles.map((role) => (
                    <span
                      key={role}
                      className="clay-chip-lilac px-2.5 py-1 font-medium lowercase"
                    >
                      {role}
                    </span>
                  ))}
                  {targetSectors.map((sector) => (
                    <span
                      key={sector}
                      className="clay-chip-sage px-2.5 py-1 font-medium"
                    >
                      {sector}
                    </span>
                  ))}
                  {preferredStage ? (
                    <span className="clay-chip-sky px-2.5 py-1 font-medium lowercase">
                      stage: {preferredStage}
                    </span>
                  ) : null}
                  {workMode ? (
                    <span className="clay-chip-butter px-2.5 py-1 font-medium">
                      {workMode}
                    </span>
                  ) : null}
                  <span className="clay-chip-peach px-2.5 py-1 font-medium lowercase">
                    tone: {preferredTone}
                  </span>
                </div>
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep(2)}
                className="clay-btn-secondary clay-focus inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold lowercase disabled:opacity-50 sm:min-h-10 sm:w-auto"
              >
                <ArrowLeft size={14} weight="bold" aria-hidden="true" />
                <span>back</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => void handleFinish()}
                className="clay-btn-primary clay-focus inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 px-6 py-3 text-sm font-semibold lowercase disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                <span>{saving ? "saving matches..." : "show my matches"}</span>
                <ArrowRight size={16} weight="bold" aria-hidden="true" />
              </button>
            </div>
          </section>

          <div className="min-w-0 lg:sticky lg:top-24">{livePreviewCard}</div>
        </div>
      ) : null}
    </div>
  );
}
