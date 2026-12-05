import { randomUUID } from "node:crypto";
import path from "node:path";
import type {
  Adapter,
  AdapterAccount,
  AdapterSession,
  AdapterUser,
  VerificationToken,
} from "@auth/core/adapters";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/lib/schema";
import { DEFAULT_RUNTIME_DATA_DIR } from "@/lib/store";
import { atomicWriteJson, readJsonOrDefault } from "@/lib/store/json-file";

interface StoredUser {
  id: string;
  name: string | null;
  email: string;
  emailVerified: string | null;
  image: string | null;
}

interface StoredSession {
  sessionToken: string;
  userId: string;
  expires: string;
}

interface StoredVerificationToken {
  identifier: string;
  token: string;
  expires: string;
}

function toAdapterUser(record: StoredUser): AdapterUser {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    emailVerified: record.emailVerified ? new Date(record.emailVerified) : null,
    image: record.image,
  };
}

function toStoredUser(user: AdapterUser): StoredUser {
  return {
    id: user.id || randomUUID(),
    name: user.name ?? null,
    email: user.email,
    emailVerified: user.emailVerified ? user.emailVerified.toISOString() : null,
    image: user.image ?? null,
  };
}

function toAdapterSession(record: StoredSession): AdapterSession {
  return {
    sessionToken: record.sessionToken,
    userId: record.userId,
    expires: new Date(record.expires),
  };
}

function toAdapterVerificationToken(
  record: StoredVerificationToken
): VerificationToken {
  return {
    identifier: record.identifier,
    token: record.token,
    expires: new Date(record.expires),
  };
}

/**
 * File-backed Auth.js v5 adapter storing JSON collections under `.data/auth/`.
 * Used when DATABASE_URL is unset so local runs and tests need no Postgres.
 */
export function createFileAuthAdapter(
  authDir = path.join(DEFAULT_RUNTIME_DATA_DIR, "auth")
): Adapter {
  const usersPath = path.join(authDir, "users.json");
  const accountsPath = path.join(authDir, "accounts.json");
  const sessionsPath = path.join(authDir, "sessions.json");
  const tokensPath = path.join(authDir, "verification-tokens.json");

  let mutex = Promise.resolve();
  function withLock<T>(task: () => Promise<T>): Promise<T> {
    const run = mutex.then(task, task);
    mutex = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  return {
    createUser(user) {
      return withLock(async () => {
        const usersList = await readJsonOrDefault<StoredUser[]>(usersPath, []);
        const stored = toStoredUser({
          ...user,
          id: user.id || randomUUID(),
        });
        const next = [
          ...usersList.filter((item) => item.id !== stored.id),
          stored,
        ];
        await atomicWriteJson(usersPath, next);
        return toAdapterUser(stored);
      });
    },

    async getUser(id) {
      const usersList = await readJsonOrDefault<StoredUser[]>(usersPath, []);
      const found = usersList.find((item) => item.id === id);
      return found ? toAdapterUser(found) : null;
    },

    async getUserByEmail(email) {
      const normalized = email.trim().toLowerCase();
      if (!normalized) return null;
      const usersList = await readJsonOrDefault<StoredUser[]>(usersPath, []);
      const found = usersList.find(
        (item) => item.email.trim().toLowerCase() === normalized
      );
      return found ? toAdapterUser(found) : null;
    },

    async getUserByAccount({ provider, providerAccountId }) {
      const [accountsList, usersList] = await Promise.all([
        readJsonOrDefault<AdapterAccount[]>(accountsPath, []),
        readJsonOrDefault<StoredUser[]>(usersPath, []),
      ]);
      const account = accountsList.find(
        (item) =>
          item.provider === provider &&
          item.providerAccountId === providerAccountId
      );
      if (!account) return null;
      const user = usersList.find((item) => item.id === account.userId);
      return user ? toAdapterUser(user) : null;
    },

    updateUser(user) {
      return withLock(async () => {
        const usersList = await readJsonOrDefault<StoredUser[]>(usersPath, []);
        const index = usersList.findIndex((item) => item.id === user.id);
        if (index === -1) {
          throw new Error(`User not found: ${user.id}`);
        }
        const existing = usersList[index];
        const updated: StoredUser = {
          id: existing.id,
          name: user.name !== undefined ? (user.name ?? null) : existing.name,
          email: user.email !== undefined ? user.email : existing.email,
          emailVerified:
            user.emailVerified !== undefined
              ? user.emailVerified
                ? user.emailVerified.toISOString()
                : null
              : existing.emailVerified,
          image:
            user.image !== undefined ? (user.image ?? null) : existing.image,
        };
        const next = [...usersList];
        next[index] = updated;
        await atomicWriteJson(usersPath, next);
        return toAdapterUser(updated);
      });
    },

    deleteUser(userId) {
      return withLock(async () => {
        const [usersList, accountsList, sessionsList] = await Promise.all([
          readJsonOrDefault<StoredUser[]>(usersPath, []),
          readJsonOrDefault<AdapterAccount[]>(accountsPath, []),
          readJsonOrDefault<StoredSession[]>(sessionsPath, []),
        ]);
        const target = usersList.find((item) => item.id === userId) ?? null;
        if (!target) return null;

        await Promise.all([
          atomicWriteJson(
            usersPath,
            usersList.filter((item) => item.id !== userId)
          ),
          atomicWriteJson(
            accountsPath,
            accountsList.filter((item) => item.userId !== userId)
          ),
          atomicWriteJson(
            sessionsPath,
            sessionsList.filter((item) => item.userId !== userId)
          ),
        ]);
        return toAdapterUser(target);
      });
    },

    linkAccount(account) {
      return withLock(async () => {
        const accountsList = await readJsonOrDefault<AdapterAccount[]>(
          accountsPath,
          []
        );
        const filtered = accountsList.filter(
          (item) =>
            !(
              item.provider === account.provider &&
              item.providerAccountId === account.providerAccountId
            )
        );
        const next = [...filtered, account];
        await atomicWriteJson(accountsPath, next);
        return account;
      });
    },

    unlinkAccount({ provider, providerAccountId }) {
      return withLock(async () => {
        const accountsList = await readJsonOrDefault<AdapterAccount[]>(
          accountsPath,
          []
        );
        const target = accountsList.find(
          (item) =>
            item.provider === provider &&
            item.providerAccountId === providerAccountId
        );
        if (!target) return undefined;
        await atomicWriteJson(
          accountsPath,
          accountsList.filter(
            (item) =>
              !(
                item.provider === provider &&
                item.providerAccountId === providerAccountId
              )
          )
        );
        return target;
      });
    },

    createSession(session) {
      return withLock(async () => {
        const sessionsList = await readJsonOrDefault<StoredSession[]>(
          sessionsPath,
          []
        );
        const stored: StoredSession = {
          sessionToken: session.sessionToken,
          userId: session.userId,
          expires: session.expires.toISOString(),
        };
        const next = [
          ...sessionsList.filter(
            (item) => item.sessionToken !== session.sessionToken
          ),
          stored,
        ];
        await atomicWriteJson(sessionsPath, next);
        return toAdapterSession(stored);
      });
    },

    async getSessionAndUser(sessionToken) {
      const [sessionsList, usersList] = await Promise.all([
        readJsonOrDefault<StoredSession[]>(sessionsPath, []),
        readJsonOrDefault<StoredUser[]>(usersPath, []),
      ]);
      const session = sessionsList.find(
        (item) => item.sessionToken === sessionToken
      );
      if (!session) return null;
      const user = usersList.find((item) => item.id === session.userId);
      if (!user) return null;
      return {
        session: toAdapterSession(session),
        user: toAdapterUser(user),
      };
    },

    updateSession(session) {
      return withLock(async () => {
        const sessionsList = await readJsonOrDefault<StoredSession[]>(
          sessionsPath,
          []
        );
        const index = sessionsList.findIndex(
          (item) => item.sessionToken === session.sessionToken
        );
        if (index === -1) return null;
        const existing = sessionsList[index];
        const updated: StoredSession = {
          sessionToken: existing.sessionToken,
          userId: session.userId ?? existing.userId,
          expires: session.expires
            ? session.expires.toISOString()
            : existing.expires,
        };
        const next = [...sessionsList];
        next[index] = updated;
        await atomicWriteJson(sessionsPath, next);
        return toAdapterSession(updated);
      });
    },

    deleteSession(sessionToken) {
      return withLock(async () => {
        const sessionsList = await readJsonOrDefault<StoredSession[]>(
          sessionsPath,
          []
        );
        const target =
          sessionsList.find((item) => item.sessionToken === sessionToken) ??
          null;
        if (!target) return null;
        await atomicWriteJson(
          sessionsPath,
          sessionsList.filter((item) => item.sessionToken !== sessionToken)
        );
        return toAdapterSession(target);
      });
    },

    createVerificationToken(verificationToken) {
      return withLock(async () => {
        const tokensList = await readJsonOrDefault<StoredVerificationToken[]>(
          tokensPath,
          []
        );
        const stored: StoredVerificationToken = {
          identifier: verificationToken.identifier,
          token: verificationToken.token,
          expires: verificationToken.expires.toISOString(),
        };
        const next = [
          ...tokensList.filter(
            (item) =>
              !(
                item.identifier === stored.identifier &&
                item.token === stored.token
              )
          ),
          stored,
        ];
        await atomicWriteJson(tokensPath, next);
        return toAdapterVerificationToken(stored);
      });
    },

    useVerificationToken({ identifier, token }) {
      return withLock(async () => {
        const tokensList = await readJsonOrDefault<StoredVerificationToken[]>(
          tokensPath,
          []
        );
        const target = tokensList.find(
          (item) => item.identifier === identifier && item.token === token
        );
        if (!target) return null;
        await atomicWriteJson(
          tokensPath,
          tokensList.filter(
            (item) => !(item.identifier === identifier && item.token === token)
          )
        );
        return toAdapterVerificationToken(target);
      });
    },
  };
}

let cachedPool: Pool | null = null;
let cachedAdapter: Adapter | null = null;

/**
 * Single Auth.js adapter factory.
 * Returns DrizzleAdapter(pg) when DATABASE_URL is set, else the file adapter.
 */
export function getAuthAdapter(): Adapter {
  if (cachedAdapter) return cachedAdapter;

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    if (!cachedPool) {
      cachedPool = new Pool({ connectionString: databaseUrl });
    }
    const db = drizzle(cachedPool, { schema });
    cachedAdapter = DrizzleAdapter(db, {
      usersTable: schema.users,
      accountsTable: schema.accounts,
      sessionsTable: schema.sessions,
      verificationTokensTable: schema.verificationTokens,
    });
    return cachedAdapter;
  }

  cachedAdapter = createFileAuthAdapter();
  return cachedAdapter;
}
