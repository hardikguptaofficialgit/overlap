import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  countSentTodayKolkata,
  getGmailDailyCap,
  getKolkataDayWindow,
} from "@/lib/email/send-policy";
import {
  isGoogleIntegrationConfigured,
  sanitizeIntegrationForClient,
} from "@/lib/integrations/google";
import { getStore } from "@/lib/store";
import { settingsPatchSchema } from "@/lib/validation";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const store = getStore();
  const [settings, integration, sentEmails, dncEntries] = await Promise.all([
    store.getUserSettings(user.id),
    store.getIntegration(user.id, "google"),
    store.listSentEmails(user.id),
    store.listDoNotContact(user.id),
  ]);

  const dailyCap = getGmailDailyCap();
  const sentTodayCount = countSentTodayKolkata(sentEmails);
  const { resetAt } = getKolkataDayWindow();

  return Response.json({
    settings,
    integration: sanitizeIntegrationForClient(integration),
    googleConfigured: isGoogleIntegrationConfigured(),
    gmailDailyCap: dailyCap,
    sentTodayCount,
    resetAt,
    dncEntries,
  });
}

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = settingsPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid settings payload."
    );
  }

  const patch: {
    openTracking?: boolean;
    autoCalendar?: boolean;
    agentMode?: "ask" | "auto";
  } = {};
  if (parsed.data.openTracking !== undefined) {
    patch.openTracking = parsed.data.openTracking;
  }
  if (parsed.data.autoCalendar !== undefined) {
    patch.autoCalendar = parsed.data.autoCalendar;
  }
  if (parsed.data.agentMode !== undefined) {
    patch.agentMode = parsed.data.agentMode;
  }

  const settings = await getStore().saveUserSettings(user.id, patch);

  return Response.json({ settings });
}
