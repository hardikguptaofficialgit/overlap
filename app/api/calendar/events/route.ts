import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { CalendarError, listUpcoming } from "@/lib/integrations/calendar";
import { calendarRateLimiter } from "@/lib/rate-limit";

export async function GET() {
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

  try {
    const events = await listUpcoming({ userId: user.id });
    return Response.json({ events, connected: true });
  } catch (err) {
    if (err instanceof CalendarError) {
      return apiError(err.status, err.code, err.message);
    }
    return apiError(
      502,
      "CALENDAR_API_FAILED",
      "Could not load Google Calendar events right now."
    );
  }
}
