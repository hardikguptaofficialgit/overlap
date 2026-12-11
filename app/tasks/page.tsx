import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { TasksView } from "@/components/tasks-view";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import {
  CalendarError,
  type CalendarEventRecord,
  getDefaultTaskDateKeys,
  listUpcoming,
} from "@/lib/integrations/calendar";
import {
  CALENDAR_EVENTS_SCOPE,
  isGoogleIntegrationConfigured,
} from "@/lib/integrations/google";
import { getStore } from "@/lib/store";
import { enrichTasks } from "@/lib/tasks/tasks";

export const metadata: Metadata = {
  title: "Tasks",
  description: "Manage follow-up tasks and upcoming Google Calendar events.",
};

async function TasksContent() {
  await connection();
  const user = await requireUser("/tasks");
  const store = getStore();

  const [tasks, drafts, people, integration] = await Promise.all([
    store.listTasks(user.id),
    store.listDrafts(user.id),
    store.listPeople(),
    store.getIntegration(user.id, "google"),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const enrichedTasks = enrichTasks({ tasks, drafts, peopleMap });

  let calendarConnected = Boolean(
    integration &&
      integration.status === "connected" &&
      integration.grantedScopes.includes(CALENDAR_EVENTS_SCOPE)
  );
  let calendarRevoked = integration?.status === "revoked";
  let initialEvents: CalendarEventRecord[] = [];
  let initialEventsError: string | null = null;

  if (calendarConnected) {
    try {
      initialEvents = await listUpcoming({ userId: user.id, store });
    } catch (err) {
      if (err instanceof CalendarError) {
        if (err.code === "reconnect_required") {
          calendarConnected = false;
          calendarRevoked = true;
        } else if (err.code === "CALENDAR_NOT_CONNECTED") {
          calendarConnected = false;
        }
        initialEventsError = err.message;
      } else {
        initialEventsError = "Could not load upcoming calendar events.";
      }
    }
  }

  const { todayKolkataKey, tomorrowKolkataKey } = getDefaultTaskDateKeys();

  return (
    <TasksView
      initialTasks={enrichedTasks}
      initialEvents={initialEvents}
      initialCalendarConnected={calendarConnected}
      initialCalendarRevoked={calendarRevoked}
      initialEventsError={initialEventsError}
      googleConfigured={isGoogleIntegrationConfigured()}
      todayKolkataKey={todayKolkataKey}
      defaultCustomDueDate={tomorrowKolkataKey}
    />
  );
}

export default function TasksPage() {
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Tasks</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Follow-up reminders created from sent outreach and your next 14 days
          on Google Calendar.
        </p>
      </header>

      <Suspense
        fallback={
          <ClayRouteSkeleton rows={4} label="Loading tasks and calendar..." />
        }
      >
        <TasksContent />
      </Suspense>
    </div>
  );
}
