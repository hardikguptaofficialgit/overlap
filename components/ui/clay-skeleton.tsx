export function ClayRouteSkeleton({
  rows = 3,
  label = "Loading...",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-label={label}>
      <div className="space-y-3">
        <div className="clay-pill h-7 w-28 bg-[var(--bg-surface-soft)]" />
        <div className="clay-inset h-9 w-56 max-w-full" />
        <div className="clay-inset h-4 w-96 max-w-full" />
      </div>

      <div className="clay-card space-y-4 p-6 sm:p-8">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="clay-card-soft space-y-2.5 p-4">
            <div className="clay-inset h-4 w-44 max-w-full" />
            <div className="clay-inset h-3 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
