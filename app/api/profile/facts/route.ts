import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  addUserProfileFact,
  editUserProfileFact,
  removeUserProfileFact,
} from "@/lib/profile/facts-service";
import { parseFactActionPayload } from "@/lib/validation";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = parseFactActionPayload(rawBody);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.message);
  }

  const payload = parsed.data;

  if (payload.action === "add") {
    const kind = payload.kind ?? payload.label ?? "other";
    const result = await addUserProfileFact({
      userId: user.id,
      kind,
      value: payload.value,
      source: payload.source,
    });
    return Response.json(
      { fact: result.fact, facts: result.facts },
      { status: result.created ? 201 : 200 }
    );
  }

  if (payload.action === "edit") {
    const result = await editUserProfileFact({
      userId: user.id,
      id: payload.id,
      kind: payload.kind ?? payload.label,
      value: payload.value,
    });
    if (!result) {
      return apiError(404, "NOT_FOUND", "Fact not found.");
    }
    return Response.json(result);
  }

  const result = await removeUserProfileFact({
    userId: user.id,
    id: payload.id,
  });
  if (!result) {
    return apiError(404, "NOT_FOUND", "Fact not found.");
  }
  return Response.json(result);
}
