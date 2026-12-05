import { CheckSquareOffset } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { TrackBoard } from "@/components/track-board";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { buildBoardState } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";

export const metadata: Metadata = {
  title: "Board",
  description: "Track outreach drafts, follow-ups, and replies.",
};

async function TrackContent() {
  await connection();
  const user = await requireUser("/track");
  const store = getStore();
  const [drafts, events, people] = await Promise.all([
    store.listDrafts(user.id),
    store.listOutreachEvents(user.id),
    store.listPeople(),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const board = buildBoardState({ drafts, events, peopleMap });

  return <TrackBoard initialBoard={board} />;
}

export default function TrackPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <CheckSquareOffset size={14} weight="bold" aria-hidden="true" />
          <span>Board</span>
        </span>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Board</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Mark as sent is user-reported. Test send to yourself arrives with email setup.
          </p>
        </div>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)] sm:text-base">
          Track drafted emails, Day-3 and Day-7 follow-ups, and founder replies.
        </p>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={3} label="Loading outreach board..." />}
      >
        <TrackContent />
      </Suspense>
    </div>
  );
}
