import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { TodayView } from "@/components/today-view";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { loadTodayPageData } from "@/lib/today/service";

export const metadata: Metadata = {
  title: "Today",
  description:
    "Follow-ups due, founder replies waiting, pending agent sends, today's tasks, and outreach analytics.",
};

async function TodayContent() {
  await connection();
  const user = await requireUser("/today");
  const data = await loadTodayPageData(user.id);

  return (
    <TodayView
      initialBuckets={data.buckets}
      initialAnalytics={data.analytics}
      calendarConnected={data.calendarConnected}
      calendarRevoked={data.calendarRevoked}
      calendarError={data.calendarError}
      googleConfigured={data.googleConfigured}
    />
  );
}

export default function TodayPage() {
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Today</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Needs action today — follow-ups, replies, agent approvals, tasks, and
          your outreach funnel.
        </p>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={5} label="Loading today's queue..." />}
      >
        <TodayContent />
      </Suspense>
    </div>
  );
}
