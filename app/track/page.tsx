import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { TrackBoard } from "@/components/track-board";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { GMAIL_METADATA_SCOPE } from "@/lib/integrations/google";
import { loadUserBoardState } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";

export const metadata: Metadata = {
  title: "Board",
  description: "Track outreach drafts, follow-ups, and replies.",
};

async function TrackContent() {
  await connection();
  const user = await requireUser("/track");
  const store = getStore();
  const [board, integration, settings, dncEntries, pendingSends] =
    await Promise.all([
      loadUserBoardState(user.id, store),
      store.getIntegration(user.id, "google"),
      store.getUserSettings(user.id),
      store.listDoNotContact(user.id),
      store.listPendingSends(user.id),
    ]);

  const pendingSendsCount = pendingSends.filter(
    (item) => item.status === "pending"
  ).length;

  const gmailConnected = Boolean(
    integration &&
      integration.status === "connected" &&
      integration.grantedScopes.includes(GMAIL_METADATA_SCOPE)
  );
  const gmailRevoked = integration?.status === "revoked";

  return (
    <TrackBoard
      initialBoard={board}
      gmailConnected={gmailConnected}
      gmailRevoked={gmailRevoked}
      initialLastSyncedAt={settings.lastReplySyncAt}
      dncEntries={dncEntries}
      openTrackingEnabled={settings.openTracking}
      pendingSendsCount={pendingSendsCount}
    />
  );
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
