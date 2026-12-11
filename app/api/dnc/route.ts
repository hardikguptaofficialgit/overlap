import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { normalizeDncEntry } from "@/lib/email/dnc";
import { getStore } from "@/lib/store";
import { dncCreateSchema } from "@/lib/validation";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const entries = await getStore().listDoNotContact(user.id);
  return Response.json({ entries });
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

  const parsed = dncCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid do-not-contact entry."
    );
  }

  const normalized = normalizeDncEntry(parsed.data.entry);
  if (!normalized) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Enter a valid email address (name@company.com) or domain (@company.com)."
    );
  }

  const saved = await getStore().saveDoNotContact(user.id, {
    id: randomUUID(),
    userId: user.id,
    entry: normalized.entry,
    kind: normalized.kind,
    reason: parsed.data.reason?.trim() || null,
    createdAt: new Date().toISOString(),
  });

  return Response.json({ entry: saved }, { status: 201 });
}

export async function DELETE(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const url = new URL(request.url);
  let id = url.searchParams.get("id")?.trim() ?? "";

  if (!id) {
    try {
      const text = await request.text();
      if (text.trim()) {
        const parsed = JSON.parse(text) as { id?: unknown };
        if (typeof parsed.id === "string") {
          id = parsed.id.trim();
        }
      }
    } catch {
      return apiError(400, "INVALID_JSON", "Invalid JSON body.");
    }
  }

  if (!id) {
    return apiError(400, "VALIDATION_ERROR", "Entry id is required.");
  }

  const deleted = await getStore().deleteDoNotContact(user.id, id);
  if (!deleted) {
    return apiError(404, "NOT_FOUND", "Do-not-contact entry not found.");
  }

  return Response.json({ deleted: true, id });
}
