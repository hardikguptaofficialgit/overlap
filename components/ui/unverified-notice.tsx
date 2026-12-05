import { Info } from "@phosphor-icons/react/ssr";

/** Notice indicating a record comes from the unverified public sample. */
export function UnverifiedNotice({
  text = "Unverified public-knowledge sample. Verify role, background, and company details directly before reaching out.",
}: {
  text?: string;
}) {
  return (
    <div className="clay-inset flex items-start gap-3 px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
      <Info
        size={16}
        weight="duotone"
        aria-hidden="true"
        className="mt-0.5 shrink-0 text-[var(--text-primary)]"
      />
      <p>{text}</p>
    </div>
  );
}
