export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

/**
 * In-memory sliding-window rate limiter keyed by user + route.
 */
export function createRateLimiter({
  windowMs,
  maxRequests,
}: RateLimiterOptions) {
  const buckets = new Map<string, number[]>();

  return {
    check(key: string, now = Date.now()): RateLimitResult {
      const cutoff = now - windowMs;
      const existing = buckets.get(key) ?? [];
      const active = existing.filter((timestamp) => timestamp > cutoff);

      if (active.length >= maxRequests) {
        buckets.set(key, active);
        const oldest = active[0] ?? now;
        const resetAt = oldest + windowMs;
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((resetAt - now) / 1000)
        );
        return {
          allowed: false,
          remaining: 0,
          resetAt,
          retryAfterSeconds,
        };
      }

      const next = [...active, now];
      buckets.set(key, next);
      const oldest = next[0] ?? now;
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - next.length),
        resetAt: oldest + windowMs,
        retryAfterSeconds: 0,
      };
    },

    reset(key?: string) {
      if (key) {
        buckets.delete(key);
      } else {
        buckets.clear();
      }
    },
  };
}

/** Shared rate limiter for POST /api/parse-cv (20 requests per 60s per user). */
export const parseCvRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
});

/** Shared rate limiter for POST /api/matches/refresh (20 requests per 60s per user). */
export const matchesRefreshRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
});

/** Shared rate limiter for POST /api/drafts/[id]/generate (30 requests per 60s per user). */
export const draftRegenerateRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
});

/** Shared rate limiter for GET /api/people/[id]/email-confidence (20 requests per 60s per user). */
export const emailConfidenceRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
});

/** Shared rate limiter for POST /api/drafts/[id]/send (5 requests per 60s per user). */
export const draftSendRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 5,
});
