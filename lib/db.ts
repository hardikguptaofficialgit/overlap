import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type OverlapDb = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __overlapPools?: Map<string, Pool>;
};

function getPoolCache(): Map<string, Pool> {
  if (!globalForDb.__overlapPools) {
    globalForDb.__overlapPools = new Map<string, Pool>();
  }
  return globalForDb.__overlapPools;
}

/** Returns the trimmed PostgreSQL connection string when configured, else null. */
export function getDatabaseUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim();
  return url ? url : null;
}

/**
 * Returns a shared serverless-friendly pg Pool (max 5 connections).
 * Does not open a network connection until a query is executed.
 */
export function getPool(connectionString?: string): Pool {
  const url = connectionString?.trim() || getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not set.");
  }

  const cache = getPoolCache();
  let pool = cache.get(url);
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      max: 5,
    });
    cache.set(url, pool);
  }
  return pool;
}

/** Returns a Drizzle ORM client backed by the shared pg Pool. */
export function getDb(connectionString?: string): OverlapDb {
  return drizzle(getPool(connectionString), { schema });
}
