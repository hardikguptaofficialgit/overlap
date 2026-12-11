import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { tasksRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import { enrichTasks, normalizeTaskDueAt } from "@/lib/tasks/tasks";
import type { Task } from "@/lib/types";
import { taskCreateSchema } from "@/lib/validation";

export async function GET() {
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

  const store = getStore();
  const [tasks, drafts, people] = await Promise.all([
    store.listTasks(user.id),
    store.listDrafts(user.id),
    store.listPeople(),
  ]);
  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));

  return Response.json({
    tasks: enrichTasks({ tasks, drafts, peopleMap }),
  });
}

export async function POST(request: Request) {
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = taskCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid task payload."
    );
  }

  const dueAtIso = normalizeTaskDueAt(parsed.data.dueAt);
  if (!dueAtIso) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Provide a valid due date (YYYY-MM-DD or ISO timestamp)."
    );
  }

  const store = getStore();
  const draftId = parsed.data.draftId ?? null;
  let personId = parsed.data.personId ?? null;

  let draft = null;
  if (draftId) {
    draft = await store.getDraft(user.id, draftId);
    if (!draft) {
      return apiError(404, "NOT_FOUND", "Draft not found.");
    }
    if (!personId) {
      personId = draft.personId;
    }
  }

  const personRecord = personId ? await store.getPerson(personId) : null;
  if (personId && !personRecord) {
    return apiError(404, "NOT_FOUND", "Person not found.");
  }

  const nowIso = new Date().toISOString();
  const task: Task = {
    id: randomUUID(),
    userId: user.id,
    draftId,
    personId,
    title: parsed.data.title,
    notes: parsed.data.notes,
    dueAt: dueAtIso,
    kind: parsed.data.kind,
    status: "open",
    calendarEventId: null,
    calendarSyncedAt: null,
    createdAt: nowIso,
  };

  const saved = await store.saveTask(user.id, task);

  return Response.json(
    {
      task: {
        ...saved,
        personName: personRecord?.person.name ?? null,
        companyName: personRecord?.company.name ?? null,
        draftSubject: draft?.subject?.trim() || null,
      },
    },
    { status: 201 }
  );
}
