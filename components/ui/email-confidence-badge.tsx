import { EnvelopeSimple } from "@phosphor-icons/react/ssr";
import type { EmailConfidence } from "@/lib/types";

const CONFIDENCE_LABELS: Record<EmailConfidence, string> = {
  listed: "Email listed",
  pattern: "Pattern match",
  unknown: "No email on file",
};

/** Displays founder email availability without fabricating addresses. */
export function EmailConfidenceBadge({
  confidence,
  email,
}: {
  confidence: EmailConfidence;
  email?: string | null;
}) {
  const label =
    confidence === "unknown" || !email
      ? "No email on file"
      : `${CONFIDENCE_LABELS[confidence]} · ${email}`;

  const chipClass =
    confidence === "listed" && email ? "clay-chip-sage" : "clay-pill";

  return (
    <span
      className={`${chipClass} inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-[var(--text-secondary)]`}
    >
      <EnvelopeSimple size={14} weight="duotone" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
