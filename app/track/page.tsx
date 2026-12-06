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
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Board</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Track drafted, sent, and replied emails. Mark as sent is self-reported.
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
