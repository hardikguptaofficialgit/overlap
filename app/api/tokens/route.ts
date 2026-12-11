import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  generateApiTokenMaterial,
  getApiTokenStatus,
  MAX_ACTIVE_API_TOKENS,
  sanitizeApiToken,
} from "@/lib/mcp/tokens";
import { getStore } from "@/lib/store";
import type { ApiToken } from "@/lib/types";
import { apiTokenCreateSchema } from "@/lib/validation";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const tokens = await getStore().listApiTokens(user.id);
  const nowMs = Date.now();
  return Response.json({
    tokens: tokens.map((token) => sanitizeApiToken(token, nowMs)),
    maxActive: MAX_ACTIVE_API_TOKENS,
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = apiTokenCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid token payload."
    );
  }

  const store = getStore();
  const nowMs = Date.now();
  const existing = await store.listApiTokens(user.id);
  const activeCount = existing.filter(
    (token) => getApiTokenStatus(token, nowMs) === "active"
  ).length;

  if (activeCount >= MAX_ACTIVE_API_TOKENS) {
    return apiError(
      400,
      "TOKEN_LIMIT_REACHED",
      `Maximum of ${MAX_ACTIVE_API_TOKENS} active tokens reached. Revoke an existing token first.`
    );
  }

  const { rawToken, prefix, hash } = generateApiTokenMaterial();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt =
    parsed.data.expiresInDays === null
      ? null
      : new Date(
          nowMs + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
        ).toISOString();

  const token: ApiToken = {
    id: randomUUID(),
    userId: user.id,
    name: parsed.data.name,
    prefix,
    hash,
    scopes: parsed.data.scopes,
    createdAt: nowIso,
    lastUsedAt: null,
    expiresAt,
    revokedAt: null,
  };

  const saved = await store.saveApiToken(user.id, token);
  return Response.json(
    {
      token: sanitizeApiToken(saved, nowMs),
      rawToken,
    },
    { status: 201 }
  );
}
