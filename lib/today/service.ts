import {
  computeOutreachFunnel,
  type OutreachFunnelAnalytics,
} from "@/lib/analytics/funnel";
import {
  CalendarError,
  type CalendarEventRecord,
  listUpcoming,
} from "@/lib/integrations/calendar";
import {
  CALENDAR_EVENTS_SCOPE,
  isGoogleIntegrationConfigured,
} from "@/lib/integrations/google";
import { enrichPendingSends } from "@/lib/mcp/agent-requests";
import { buildBoardState } from "@/lib/outreach/board";
import { getStore, type OverlapStore } from "@/lib/store";
import { enrichTasks } from "@/lib/tasks/tasks";
import { buildTodayBuckets, type TodayBuckets } from "@/lib/today/buckets";

export interface TodayPageData {
  buckets: TodayBuckets;
  analytics: OutreachFunnelAnalytics;
  calendarConnected: boolean;
  calendarRevoked: boolean;
  calendarError: string | null;
  googleConfigured: boolean;
}

export async function loadTodayPageData(
  userId: string,
  store: OverlapStore = getStore()
): Promise<TodayPageData> {
  const [
    matches,
    drafts,
    events,
    people,
    companies,
    sentEmails,
    emailOpens,
    tasks,
    pendingSends,
    integration,
  ] = await Promise.all([
    store.listMatches(userId),
    store.listDrafts(userId),
    store.listOutreachEvents(userId),
    store.listPeople(),
    store.listCompanies(),
    store.listSentEmails(userId),
    store.listEmailOpens(userId),
    store.listTasks(userId),
    store.listPendingSends(userId),
    store.getIntegration(userId, "google"),
  ]);

  let calendarConnected = Boolean(
    integration &&
      integration.status === "connected" &&
      integration.grantedScopes.includes(CALENDAR_EVENTS_SCOPE)
  );
  let calendarRevoked = integration?.status === "revoked";
  let calendarEvents: CalendarEventRecord[] = [];
  let calendarError: string | null = null;

  if (calendarConnected) {
    try {
      calendarEvents = await listUpcoming({ userId, store });
    } catch (err) {
      if (err instanceof CalendarError) {
        if (err.code === "reconnect_required") {
          calendarConnected = false;
          calendarRevoked = true;
        } else if (err.code === "CALENDAR_NOT_CONNECTED") {
          calendarConnected = false;
        }
        calendarError = err.message;
      } else {
        calendarError = "Could not load today's calendar events.";
      }
    }
  }

  const nowMs = Date.now();
  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const companiesById = new Map(companies.map((c) => [c.id, c]));

  const board = buildBoardState({
    drafts,
    events,
    peopleMap,
    sentEmails,
    emailOpens,
    tasks,
    now: nowMs,
  });

  const enrichedTasks = enrichTasks({ tasks, drafts, peopleMap });
  const enrichedApprovals = enrichPendingSends({
    requests: pendingSends,
    drafts,
    peopleMap,
  });

  const buckets = buildTodayBuckets({
    board,
    events,
    tasks: enrichedTasks,
    pendingSends: enrichedApprovals,
    calendarEvents,
    now: nowMs,
  });

  const analytics = computeOutreachFunnel({
    matches,
    drafts,
    events,
    sentEmails,
    emailOpens,
    companiesById,
    nowMs,
  });

  return {
    buckets,
    analytics,
    calendarConnected,
    calendarRevoked,
    calendarError,
    googleConfigured: isGoogleIntegrationConfigured(),
  };
}
