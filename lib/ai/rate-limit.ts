import { apiError } from "@/lib/api-error";
import { aiCallsRateLimiter, type RateLimitResult } from "@/lib/rate-limit";

export interface AiRateLimiterLike {
  check(key: string, now?: number): Promise<RateLimitResult>;
}

/**
 * Enforces the per-user AI rate limiter and returns a friendly 429 Response
 * with a `Retry-After` header when exceeded, or `null` when allowed.
 */
export async function checkAiRateLimit(
  userId: string,
  actionLabel = "AI requests",
  limiter: AiRateLimiterLike = aiCallsRateLimiter
): Promise<Response | null> {
  const limit = await limiter.check(userId);
  if (limit.allowed) {
    return null;
  }

  return apiError(
    429,
    "RATE_LIMITED",
    `Too many ${actionLabel}. Try again in ${limit.retryAfterSeconds}s.`,
    { "Retry-After": String(limit.retryAfterSeconds) }
  );
}
