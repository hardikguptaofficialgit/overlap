import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { generateApiTokenMaterial, sanitizeApiToken } from "@/lib/mcp/tokens";
import { getStore } from "@/lib/store";
import type { ApiToken } from "@/lib/types";
import { routeIdSchema } from "@/lib/validation";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid token id.");
  }

  const store = getStore();
  const existing = await store.getApiToken(user.id, validId.data);
  if (!existing) {
    return apiError(404, "NOT_FOUND", "Token not found.");
  }

  if (existing.revokedAt) {
    return apiError(409, "TOKEN_REVOKED", "Revoked tokens cannot be rotated.");
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  await store.saveApiToken(user.id, {
    ...existing,
    revokedAt: nowIso,
  });

  let nextExpiresAt: string | null = null;
  if (existing.expiresAt) {
    const createdMs = Date.parse(existing.createdAt);
    const prevExpMs = Date.parse(existing.expiresAt);
    const durationMs =
      !Number.isNaN(createdMs) && !Number.isNaN(prevExpMs) && prevExpMs > createdMs
        ? prevExpMs - createdMs
        : 90 * 24 * 60 * 60 * 1000;
    nextExpiresAt = new Date(nowMs + durationMs).toISOString();
  }

  const { rawToken, prefix, hash } = generateApiTokenMaterial();
  const replacement: ApiToken = {
    id: randomUUID(),
    userId: user.id,
    name: existing.name,
    prefix,
    hash,
    scopes: existing.scopes,
    createdAt: nowIso,
    lastUsedAt: null,
    expiresAt: nextExpiresAt,
    revokedAt: null,
  };

  const saved = await store.saveApiToken(user.id, replacement);
  return Response.json({
    token: sanitizeApiToken(saved, nowMs),
    rawToken,
    revokedTokenId: existing.id,
  });
}
