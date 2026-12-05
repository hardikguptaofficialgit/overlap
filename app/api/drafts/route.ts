import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import type { Draft } from "@/lib/types";
import { draftCreateSchema } from "@/lib/validation";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const store = getStore();
  const [drafts, people] = await Promise.all([
    store.listDrafts(user.id),
    store.listPeople(),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const sorted = [...drafts].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );

  const enriched = sorted.map((draft) => {
    const personRecord = peopleMap.get(draft.personId);
    return {
      ...draft,
      person: personRecord?.person ?? null,
      company: personRecord?.company ?? null,
    };
  });

  return Response.json({ drafts: enriched });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = draftCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid draft payload."
    );
  }

  const store = getStore();
  const personRecord = await store.getPerson(parsed.data.personId);
  if (!personRecord) {
    return apiError(404, "NOT_FOUND", "Founder not found.");
  }

  const now = new Date().toISOString();
  const draft: Draft = {
    id: randomUUID(),
    userId: user.id,
    personId: personRecord.person.id,
    companyId: personRecord.company.id,
    subject: parsed.data.subject,
    body: parsed.data.body,
    status: "draft",
    createdAt: now,
    updatedAt: now,
  };

  await store.saveDraft(user.id, draft);
  return Response.json({ draft }, { status: 201 });
}
