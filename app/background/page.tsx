import {
  ArrowRight,
  FileArrowUp,
  NotePencil,
  UploadSimple,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";

export default function BackgroundPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <NotePencil size={14} weight="bold" aria-hidden="true" />
          <span>Step 1</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">
          Add your background
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Share your CV and a couple of quick notes so Overlap can highlight
          authentic talking points with startup founders. (M1 visual placeholder)
        </p>
      </header>

      <section className="clay-card space-y-6 p-6 sm:p-8">
        <div>
          <label
            htmlFor="cv-upload-placeholder"
            className="block text-sm font-semibold"
          >
            Resume or CV (PDF)
          </label>
          <div className="clay-inset mt-2.5 flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <span className="clay-chip-lilac inline-flex h-12 w-12 items-center justify-center">
              <FileArrowUp size={24} weight="duotone" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium">
                Drop your CV here or choose a file
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                PDF up to 5 MB — parsing will be connected in a later milestone
              </p>
            </div>
            <label
              htmlFor="cv-upload-placeholder"
              className="clay-btn-secondary clay-focus mt-1 inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-xs font-semibold"
            >
              <UploadSimple size={15} weight="bold" aria-hidden="true" />
              <span>Select PDF</span>
              <input
                id="cv-upload-placeholder"
                type="file"
                accept=".pdf"
                className="sr-only"
              />
            </label>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <label
              htmlFor="target-startups"
              className="block text-sm font-semibold"
            >
              What startups or problems pull you in?
            </label>
            <textarea
              id="target-startups"
              rows={4}
              readOnly
              defaultValue="Early-stage fintech, developer tooling, or logistics teams in Bengaluru / Mumbai with strong engineering craft."
              className="clay-inset clay-focus w-full resize-none px-4 py-3 text-sm leading-relaxed text-[var(--text-primary)]"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="proof-of-work"
              className="block text-sm font-semibold"
            >
              One project you built that proves your range
            </label>
            <textarea
              id="proof-of-work"
              rows={4}
              readOnly
              defaultValue="Built an idempotent webhook processor and reconciliation dashboard handling 40k daily events in TypeScript."
              className="clay-inset clay-focus w-full resize-none px-4 py-3 text-sm leading-relaxed text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <p className="text-xs text-[var(--text-muted)]">
            Placeholder form only — nothing is uploaded or saved yet.
          </p>
          <Link
            href="/people"
            className="clay-btn-primary clay-focus inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold"
          >
            <span>Continue to People</span>
            <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}
