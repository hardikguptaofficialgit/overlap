import { z } from "zod";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  isFakeGoogleEnabled,
  simulateFakeGoogleReply,
} from "@/lib/integrations/fake-google";

const fakeReplySchema = z.object({
  threadId: z.string().trim().min(1, "threadId is required.").max(200),
  from: z.string().trim().email().max(200).optional(),
});

export async function POST(request: Request) {
  if (!isFakeGoogleEnabled()) {
    return apiError(404, "NOT_FOUND", "Not found.");
  }

  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = fakeReplySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid reply payload."
    );
  }

  const result = await simulateFakeGoogleReply({
    threadId: parsed.data.threadId,
    userId: user.id,
    from: parsed.data.from,
  });

  if (!result.ok) {
    return apiError(404, "THREAD_NOT_FOUND", result.error);
  }

  return Response.json(result);
}
