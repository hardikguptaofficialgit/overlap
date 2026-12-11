import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { deleteEvent } from "@/lib/integrations/calendar";
import { getRequestOrigin } from "@/lib/integrations/google";
import { tasksRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import {
  enrichTasks,
  normalizeTaskDueAt,
  syncTaskToCalendar,
} from "@/lib/tasks/tasks";
import { routeIdSchema, taskPatchSchema } from "@/lib/validation";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await tasksRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many task requests. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid task id.");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = taskPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid task update."
    );
  }

  const store = getStore();
  const existing = await store.getTask(user.id, validId.data);
  if (!existing) {
    return apiError(404, "NOT_FOUND", "Task not found.");
  }

  let nextDueAt = existing.dueAt;
  if (parsed.data.dueAt !== undefined) {
    const normalized = normalizeTaskDueAt(parsed.data.dueAt);
    if (!normalized) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        "Provide a valid due date (YYYY-MM-DD or ISO timestamp)."
      );
    }
    nextDueAt = normalized;
  }

  const nextStatus = parsed.data.status ?? existing.status;

  if (nextStatus === "done" && existing.calendarEventId) {
    try {
      await deleteEvent({
        userId: user.id,
        eventId: existing.calendarEventId,
        store,
      });
    } catch {
      // Best-effort calendar cleanup on completion
    }
  }

  let updated = await store.saveTask(user.id, {
    ...existing,
    status: nextStatus,
    dueAt: nextDueAt,
    title: parsed.data.title ?? existing.title,
    notes: parsed.data.notes ?? existing.notes,
    calendarEventId: nextStatus === "done" ? null : existing.calendarEventId,
    calendarSyncedAt: nextStatus === "done" ? null : existing.calendarSyncedAt,
  });

  const contentChanged =
    parsed.data.dueAt !== undefined ||
    parsed.data.title !== undefined ||
    parsed.data.notes !== undefined;

  if (updated.status !== "done" && updated.calendarEventId && contentChanged) {
    try {
      const synced = await syncTaskToCalendar({
        store,
        userId: user.id,
        task: updated,
        origin: getRequestOrigin(request),
      });
      updated = synced.task;
    } catch {
      // Best-effort calendar update; task update still succeeds
    }
  }

  const [drafts, people] = await Promise.all([
    store.listDrafts(user.id),
    store.listPeople(),
  ]);
  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const [enriched] = enrichTasks({ tasks: [updated], drafts, peopleMap });

  return Response.json({ task: enriched });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await tasksRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many task requests. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid task id.");
  }

  const store = getStore();
  const existing = await store.getTask(user.id, validId.data);
  if (!existing) {
    return apiError(404, "NOT_FOUND", "Task not found.");
  }

  if (existing.calendarEventId) {
    try {
      await deleteEvent({
        userId: user.id,
        eventId: existing.calendarEventId,
        store,
      });
    } catch {
      // Best-effort calendar cleanup
    }
  }

  await store.deleteTask(user.id, existing.id);
  return Response.json({ deleted: true, id: existing.id });
}
