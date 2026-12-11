import { z } from "zod";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { disconnectGoogleIntegration } from "@/lib/integrations/google";

const disconnectSchema = z
  .object({
    feature: z.enum(["gmail", "calendar"]).optional().default("gmail"),
  })
  .optional()
  .default({ feature: "gmail" });

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = disconnectSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid disconnect payload."
    );
  }

  const result = await disconnectGoogleIntegration(user.id);
  return Response.json({
    ok: true,
    feature: parsed.data.feature,
    ...result,
  });
}
