import { eq, like } from "drizzle-orm";
import { getDatabaseUrl, getDb } from "./db";
import { rateLimits } from "./schema";

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
}

export interface PersistentRateLimiterOptions extends RateLimiterOptions {
  namespace: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

function evaluateSlidingWindow(
  existing: number[],
  windowMs: number,
  maxRequests: number,
  now: number
): { result: RateLimitResult; nextTimestamps: number[] } {
  const cutoff = now - windowMs;
  const active = existing.filter((timestamp) => timestamp > cutoff);

  if (active.length >= maxRequests) {
    const oldest = active[0] ?? now;
    const resetAt = oldest + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    return {
      result: {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      },
      nextTimestamps: active,
    };
  }

  const next = [...active, now];
  const oldest = next[0] ?? now;
  return {
    result: {
      allowed: true,
      remaining: Math.max(0, maxRequests - next.length),
      resetAt: oldest + windowMs,
      retryAfterSeconds: 0,
    },
    nextTimestamps: next,
  };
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
      const existing = buckets.get(key) ?? [];
      const { result, nextTimestamps } = evaluateSlidingWindow(
        existing,
        windowMs,
        maxRequests,
        now
      );
      buckets.set(key, nextTimestamps);
      return result;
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

/**
 * Sliding-window rate limiter that persists buckets in PostgreSQL (`rate_limits`)
 * when DATABASE_URL is set, and falls back to the in-memory limiter locally.
 */
export function createPersistentRateLimiter({
  namespace,
  windowMs,
  maxRequests,
}: PersistentRateLimiterOptions) {
  const memoryFallback = createRateLimiter({ windowMs, maxRequests });

  return {
    async check(
      key: string,
      now = Date.now(),
      connectionString?: string
    ): Promise<RateLimitResult> {
      const databaseUrl = connectionString?.trim() || getDatabaseUrl();
      if (!databaseUrl) {
        return memoryFallback.check(key, now);
      }

      const db = getDb(databaseUrl);
      const scopedKey = `${namespace}:${key}`;

      return db.transaction(async (tx) => {
        await tx
          .insert(rateLimits)
          .values({
            key: scopedKey,
            timestamps: [],
            updatedAt: new Date(now),
          })
          .onConflictDoNothing({ target: rateLimits.key });

        const [row] = await tx
          .select()
          .from(rateLimits)
          .where(eq(rateLimits.key, scopedKey))
          .for("update");

        const existing = Array.isArray(row?.timestamps) ? row.timestamps : [];
        const { result, nextTimestamps } = evaluateSlidingWindow(
          existing,
          windowMs,
          maxRequests,
          now
        );

        await tx
          .update(rateLimits)
          .set({
            timestamps: nextTimestamps,
            updatedAt: new Date(now),
          })
          .where(eq(rateLimits.key, scopedKey));

        return result;
      });
    },

    async reset(key?: string, connectionString?: string): Promise<void> {
      const databaseUrl = connectionString?.trim() || getDatabaseUrl();
      if (!databaseUrl) {
        memoryFallback.reset(key);
        return;
      }

      const db = getDb(databaseUrl);
      if (key) {
        await db
          .delete(rateLimits)
          .where(eq(rateLimits.key, `${namespace}:${key}`));
      } else {
        await db
          .delete(rateLimits)
          .where(like(rateLimits.key, `${namespace}:%`));
      }
    },
  };
}

/** Shared rate limiter for POST /api/parse-cv (20 requests per 60s per user). */
export const parseCvRateLimiter = createPersistentRateLimiter({
  namespace: "parse-cv",
  windowMs: 60_000,
  maxRequests: 20,
});

/** Shared rate limiter for POST /api/matches/refresh (20 requests per 60s per user). */
export const matchesRefreshRateLimiter = createPersistentRateLimiter({
  namespace: "matches-refresh",
  windowMs: 60_000,
  maxRequests: 20,
});

/** Shared rate limiter for POST /api/drafts/[id]/generate and follow-ups (30 requests per 60s per user). */
export const draftRegenerateRateLimiter = createPersistentRateLimiter({
  namespace: "draft-regenerate",
  windowMs: 60_000,
  maxRequests: 30,
});

/** Shared rate limiter for GET /api/people/[id]/email-confidence (20 requests per 60s per user). */
export const emailConfidenceRateLimiter = createPersistentRateLimiter({
  namespace: "email-confidence",
  windowMs: 60_000,
  maxRequests: 20,
});

/** Shared rate limiter for POST /api/drafts/[id]/send (5 requests per 60s per user). */
export const draftSendRateLimiter = createPersistentRateLimiter({
  namespace: "draft-send",
  windowMs: 60_000,
  maxRequests: 5,
});

/** Shared rate limiter for AI-powered routes (30 requests per 10 min per user). */
export const aiCallsRateLimiter = createPersistentRateLimiter({
  namespace: "ai-calls",
  windowMs: 10 * 60_000,
  maxRequests: 30,
});

/** Shared rate limiter for POST /api/matches/preview (60 requests per 60s per user). */
export const matchesPreviewRateLimiter = createPersistentRateLimiter({
  namespace: "matches-preview",
  windowMs: 60_000,
  maxRequests: 60,
});

/** Shared rate limiter for POST /api/drafts/[id]/gmail-send (5 requests per 60s per user). */
export const gmailSendRateLimiter = createPersistentRateLimiter({
  namespace: "gmail-send",
  windowMs: 60_000,
  maxRequests: 5,
});

/** Shared rate limiter for POST /api/track/sync (1 request per 30s per user). */
export const replySyncRateLimiter = createPersistentRateLimiter({
  namespace: "reply-sync",
  windowMs: 30_000,
  maxRequests: 1,
});

/** Shared rate limiter for /api/tasks routes (60 requests per 60s per user). */
export const tasksRateLimiter = createPersistentRateLimiter({
  namespace: "tasks",
  windowMs: 60_000,
  maxRequests: 60,
});

/** Shared rate limiter for Google Calendar routes (30 requests per 60s per user). */
export const calendarRateLimiter = createPersistentRateLimiter({
  namespace: "calendar",
  windowMs: 60_000,
  maxRequests: 30,
});

/** Shared rate limiter for MCP API tokens (60 tool calls per 60s per token). */
export const mcpTokenRateLimiter = createPersistentRateLimiter({
  namespace: "mcp-token",
  windowMs: 60_000,
  maxRequests: 60,
});
