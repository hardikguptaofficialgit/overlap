import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { syncGmailReplies } from "@/lib/email/reply-sync";
import { loadUserBoardState } from "@/lib/outreach/board";
import { replySyncRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";

export async function POST() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await replySyncRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Reply sync runs at most once every 30s. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const store = getStore();
  const result = await syncGmailReplies({
    userId: user.id,
    userEmail: user.email,
    store,
  });

  if (!result.ok) {
    const status =
      result.code === "GMAIL_NOT_CONNECTED" ||
      result.code === "reconnect_required"
        ? 412
        : 502;
    const message =
      result.code === "GMAIL_NOT_CONNECTED"
        ? "Connect Gmail in Settings to sync replies."
        : result.code === "reconnect_required"
          ? "Gmail connection expired or was revoked. Reconnect in Settings."
          : "Could not sync replies from Gmail right now.";
    return apiError(status, result.code ?? "SYNC_FAILED", message);
  }

  const board = await loadUserBoardState(user.id, store);
  return Response.json({
    synced: true,
    repliesFound: result.repliesFound,
    checked: result.checked,
    deletedThreads: result.deletedThreads,
    lastReplySyncAt: result.lastReplySyncAt,
    board,
  });
}
