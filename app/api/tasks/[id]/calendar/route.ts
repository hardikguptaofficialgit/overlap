import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { CalendarError } from "@/lib/integrations/calendar";
import { getRequestOrigin } from "@/lib/integrations/google";
import { calendarRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import {
  enrichTasks,
  removeTaskFromCalendar,
  syncTaskToCalendar,
} from "@/lib/tasks/tasks";
import { routeIdSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await calendarRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many Calendar requests. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid task id.");
  }

  const store = getStore();
  const task = await store.getTask(user.id, validId.data);
  if (!task) {
    return apiError(404, "NOT_FOUND", "Task not found.");
  }

  try {
    const result = await syncTaskToCalendar({
      store,
      userId: user.id,
      task,
      origin: getRequestOrigin(request),
    });

    const [drafts, people] = await Promise.all([
      store.listDrafts(user.id),
      store.listPeople(),
    ]);
    const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
    const [enriched] = enrichTasks({
      tasks: [result.task],
      drafts,
      peopleMap,
    });

    return Response.json({
      task: enriched,
      event: result.event,
      action: result.action,
    });
  } catch (err) {
    if (err instanceof CalendarError) {
      return apiError(err.status, err.code, err.message);
    }
    return apiError(
      502,
      "CALENDAR_API_FAILED",
      "Could not sync this task to Google Calendar."
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await calendarRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many Calendar requests. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid task id.");
  }

  const store = getStore();
  const task = await store.getTask(user.id, validId.data);
  if (!task) {
    return apiError(404, "NOT_FOUND", "Task not found.");
  }

  try {
    const updated = await removeTaskFromCalendar({
      store,
      userId: user.id,
      task,
    });

    const [drafts, people] = await Promise.all([
      store.listDrafts(user.id),
      store.listPeople(),
    ]);
    const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
    const [enriched] = enrichTasks({ tasks: [updated], drafts, peopleMap });

    return Response.json({
      task: enriched,
      removed: true,
    });
  } catch (err) {
    if (err instanceof CalendarError) {
      return apiError(err.status, err.code, err.message);
    }
    return apiError(
      502,
      "CALENDAR_API_FAILED",
      "Could not remove this event from Google Calendar."
    );
  }
}
