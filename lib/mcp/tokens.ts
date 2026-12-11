import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isDevLoginEnabled } from "@/lib/auth/capabilities";
import { getStore, type OverlapStore } from "@/lib/store";
import type {
  ApiToken,
  ApiTokenScope,
  ApiTokenStatus,
  SanitizedApiToken,
} from "@/lib/types";

export const API_TOKEN_SCOPES: readonly ApiTokenScope[] = [
  "read",
  "draft",
  "send",
  "calendar",
] as const;

export const MAX_ACTIVE_API_TOKENS = 10;
export const TOKEN_PREFIX = "ovl_";
const RAW_TOKEN_PATTERN = /^ovl_[A-Za-z0-9_-]{32,128}$/;

export function hashApiToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Constant-time SHA-256 hex digest comparison to prevent timing side-channels.
 */
export function constantTimeHashEqual(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex.trim().toLowerCase(), "utf8");
  const bBuf = Buffer.from(bHex.trim().toLowerCase(), "utf8");
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) {
    return false;
  }
  return timingSafeEqual(aBuf, bBuf);
}

/**
 * Generates a fresh `ovl_` + 32-byte base64url token, its 8-char prefix, and sha256 hash.
 * Raw token must only be returned once to the creator.
 */
export function generateApiTokenMaterial(): {
  rawToken: string;
  prefix: string;
  hash: string;
} {
  const rawToken = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const prefix = rawToken.slice(0, 8);
  const hash = hashApiToken(rawToken);
  return { rawToken, prefix, hash };
}

export function getApiTokenStatus(
  token: Pick<ApiToken, "revokedAt" | "expiresAt">,
  nowMs = Date.now()
): ApiTokenStatus {
  if (token.revokedAt) {
    return "revoked";
  }
  if (token.expiresAt) {
    const expMs = Date.parse(token.expiresAt);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      return "expired";
    }
  }
  return "active";
}

export function sanitizeApiToken(
  token: ApiToken,
  nowMs = Date.now()
): SanitizedApiToken {
  return {
    id: token.id,
    userId: token.userId,
    name: token.name,
    prefix: token.prefix,
    scopes: token.scopes,
    createdAt: token.createdAt,
    lastUsedAt: token.lastUsedAt,
    expiresAt: token.expiresAt,
    revokedAt: token.revokedAt,
    status: getApiTokenStatus(token, nowMs),
  };
}

export type McpAuthFailureReason =
  | "mcp_auth_missing"
  | "mcp_auth_malformed"
  | "mcp_auth_unknown"
  | "mcp_auth_revoked"
  | "mcp_auth_expired";

export type McpAuthResult =
  | { ok: true; token: ApiToken; userId: string }
  | { ok: false; reason: McpAuthFailureReason };

/**
 * Authenticates an MCP Authorization Bearer token using constant-time sha256 comparison.
 * Emits distinct internal log codes while callers return a single generic 401 message.
 */
export async function authenticateMcpBearerToken(
  authHeader: string | null | undefined,
  store: OverlapStore = getStore(),
  nowMs = Date.now()
): Promise<McpAuthResult> {
  if (!authHeader || !authHeader.trim()) {
    return { ok: false, reason: "mcp_auth_missing" };
  }

  const match = authHeader.trim().match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { ok: false, reason: "mcp_auth_malformed" };
  }

  const rawToken = match[1]!.trim();
  if (!RAW_TOKEN_PATTERN.test(rawToken)) {
    return { ok: false, reason: "mcp_auth_malformed" };
  }

  const computedHash = hashApiToken(rawToken);
  const record = await store.getApiTokenByHash(computedHash);
  if (!record || !constantTimeHashEqual(computedHash, record.hash)) {
    return { ok: false, reason: "mcp_auth_unknown" };
  }

  if (record.revokedAt) {
    return { ok: false, reason: "mcp_auth_revoked" };
  }

  if (record.expiresAt) {
    const expMs = Date.parse(record.expiresAt);
    if (Number.isNaN(expMs) || expMs <= nowMs) {
      return { ok: false, reason: "mcp_auth_expired" };
    }
  }

  const updated = await store.saveApiToken(record.userId, {
    ...record,
    lastUsedAt: new Date(nowMs).toISOString(),
  });

  return { ok: true, token: updated, userId: updated.userId };
}

/**
 * Dev-only store helper to force-expire an API token in non-production environments
 * when ALLOW_DEV_LOGIN=true. Throws outside dev mode.
 */
export async function expireApiTokenForDev(
  userId: string,
  tokenId: string,
  store: OverlapStore = getStore(),
  nowMs = Date.now()
): Promise<ApiToken | null> {
  if (process.env.NODE_ENV === "production" || !isDevLoginEnabled()) {
    throw new Error("expireApiTokenForDev is disabled outside dev mode.");
  }

  const existing = await store.getApiToken(userId, tokenId);
  if (!existing) {
    return null;
  }

  return store.saveApiToken(userId, {
    ...existing,
    expiresAt: new Date(nowMs - 60_000).toISOString(),
  });
}
