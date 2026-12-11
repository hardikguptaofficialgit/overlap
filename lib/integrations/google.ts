import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { resolveAuthSecrets } from "@/lib/auth/cookies";
import {
  buildFakeAccessToken,
  buildFakeRefreshToken,
  isFakeGoogleEnabled,
  resolveGoogleFetch,
} from "@/lib/integrations/fake-google";
import { getStore, type OverlapStore } from "@/lib/store";
import type { UserIntegration } from "@/lib/types";

export type GoogleFeature = "gmail" | "calendar";
export type FetchLike = typeof fetch;

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const GMAIL_METADATA_SCOPE =
  "https://www.googleapis.com/auth/gmail.metadata";
export const CALENDAR_EVENTS_SCOPE =
  "https://www.googleapis.com/auth/calendar.events";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const GOOGLE_USERINFO_URL =
  "https://openidconnect.googleapis.com/v1/userinfo";

export const GOOGLE_OAUTH_NONCE_COOKIE = "overlap_google_oauth_nonce";
export const GOOGLE_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const TOKEN_REFRESH_BUFFER_MS = 60 * 1000; // 60 seconds

const HKDF_SALT = Buffer.from("overlap-google-tokens-v1", "utf8");
const HKDF_INFO = Buffer.from("aes-256-gcm", "utf8");
const STATE_HKDF_INFO = Buffer.from("oauth-state-hmac", "utf8");

export const FEATURE_SCOPES: Record<GoogleFeature, readonly string[]> = {
  gmail: ["openid", "email", GMAIL_SEND_SCOPE, GMAIL_METADATA_SCOPE],
  calendar: ["openid", "email", CALENDAR_EVENTS_SCOPE],
};

export const FEATURE_REQUIRED_SCOPES: Record<GoogleFeature, readonly string[]> =
  {
    gmail: [GMAIL_SEND_SCOPE, GMAIL_METADATA_SCOPE],
    calendar: [CALENDAR_EVENTS_SCOPE],
  };

export type IntegrationErrorCode =
  | "not_connected"
  | "scope_missing"
  | "reconnect_required"
  | "refresh_failed"
  | "not_configured";

export class IntegrationError extends Error {
  readonly code: IntegrationErrorCode;

  constructor(code: IntegrationErrorCode, message: string) {
    super(message);
    this.name = "IntegrationError";
    this.code = code;
  }
}

export interface GoogleOAuthStatePayload {
  userId: string;
  feature: GoogleFeature;
  nonce: string;
  exp: number;
}

export function isGoogleIntegrationConfigured(): boolean {
  if (isFakeGoogleEnabled() && resolveAuthSecrets().length > 0) {
    return true;
  }
  return Boolean(
    process.env.AUTH_GOOGLE_ID?.trim() &&
      process.env.AUTH_GOOGLE_SECRET?.trim() &&
      resolveAuthSecrets().length > 0
  );
}

/**
 * Connects a Google feature immediately with fake encrypted tokens when
 * `isFakeGoogleEnabled()` is true (NODE_ENV !== "production" && OVERLAP_FAKE_GOOGLE === "true").
 */
export async function connectFakeGoogleFeature({
  userId,
  userEmail,
  feature,
  store = getStore(),
  authSecret,
  nowMs = Date.now(),
}: {
  userId: string;
  userEmail?: string | null;
  feature: GoogleFeature;
  store?: OverlapStore;
  authSecret?: string;
  nowMs?: number;
}): Promise<{ googleEmail: string; grantedScopes: string[] }> {
  if (!isFakeGoogleEnabled()) {
    throw new IntegrationError(
      "not_configured",
      "Fake Google transport is disabled."
    );
  }
  requireAuthSecret(authSecret);

  const existing = await store.getIntegration(userId, "google");
  const mergedScopes = Array.from(
    new Set([...(existing?.grantedScopes ?? []), ...FEATURE_SCOPES[feature]])
  );
  const googleEmail =
    userEmail?.trim().toLowerCase() ||
    existing?.googleEmail ||
    "dev@overlap.local";
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + 3600 * 1000).toISOString();

  await store.saveIntegration(userId, {
    id: existing?.id ?? randomUUID(),
    userId,
    provider: "google",
    grantedScopes: mergedScopes,
    accessTokenEncrypted: encryptToken(buildFakeAccessToken(userId), authSecret),
    refreshTokenEncrypted: encryptToken(
      buildFakeRefreshToken(userId),
      authSecret
    ),
    expiresAt,
    googleEmail,
    status: "connected",
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  });

  return { googleEmail, grantedScopes: mergedScopes };
}

function requireAuthSecret(explicitSecret?: string): string {
  const secret = explicitSecret?.trim() || resolveAuthSecrets()[0];
  if (!secret) {
    throw new IntegrationError(
      "not_configured",
      "AUTH_SECRET is required for Google integration."
    );
  }
  return secret;
}

function requireGoogleClientCreds(
  clientId?: string,
  clientSecret?: string
): { clientId: string; clientSecret: string } {
  const id = clientId?.trim() || process.env.AUTH_GOOGLE_ID?.trim();
  const secret = clientSecret?.trim() || process.env.AUTH_GOOGLE_SECRET?.trim();
  if (!id || !secret) {
    throw new IntegrationError(
      "not_configured",
      "Google OAuth credentials are not configured."
    );
  }
  return { clientId: id, clientSecret: secret };
}

function deriveEncryptionKey(authSecret: string): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(authSecret, "utf8"),
      HKDF_SALT,
      HKDF_INFO,
      32
    )
  );
}

function deriveStateHmacKey(authSecret: string): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(authSecret, "utf8"),
      HKDF_SALT,
      STATE_HKDF_INFO,
      32
    )
  );
}

/** Encrypts a token with AES-256-GCM using a key derived from AUTH_SECRET via HKDF. */
export function encryptToken(plaintext: string, explicitSecret?: string): string {
  const secret = requireAuthSecret(explicitSecret);
  const key = deriveEncryptionKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

/** Decrypts an AES-256-GCM encrypted token. Throws on tamper or wrong secret. */
export function decryptToken(payload: string, explicitSecret?: string): string {
  const secret = requireAuthSecret(explicitSecret);
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted token format.");
  }
  const iv = Buffer.from(parts[1]!, "base64url");
  const tag = Buffer.from(parts[2]!, "base64url");
  const ciphertext = Buffer.from(parts[3]!, "base64url");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Invalid encrypted token lengths.");
  }
  const key = deriveEncryptionKey(secret);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}

/** Signs an OAuth state token `{ userId, feature, nonce, exp }` with HMAC-SHA256. */
export function signGoogleOAuthState(
  input: {
    userId: string;
    feature: GoogleFeature;
    nonce?: string;
    exp?: number;
  },
  opts?: { secret?: string; nowMs?: number }
): { state: string; nonce: string; exp: number } {
  const secret = requireAuthSecret(opts?.secret);
  const nowMs = opts?.nowMs ?? Date.now();
  const nonce = input.nonce ?? randomBytes(16).toString("base64url");
  const exp = input.exp ?? nowMs + GOOGLE_STATE_TTL_MS;
  const payload: GoogleOAuthStatePayload = {
    userId: input.userId,
    feature: input.feature,
    nonce,
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const key = deriveStateHmacKey(secret);
  const sig = createHmac("sha256", key).update(encoded).digest("base64url");
  return { state: `${encoded}.${sig}`, nonce, exp };
}

/** Verifies HMAC signature, payload shape, and expiry of an OAuth state token. */
export function verifyGoogleOAuthState(
  state: string,
  opts?: { secret?: string; nowMs?: number }
): GoogleOAuthStatePayload | null {
  try {
    const secret = requireAuthSecret(opts?.secret);
    const parts = state.split(".");
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;

    const key = deriveStateHmacKey(secret);
    const expectedSig = createHmac("sha256", key).update(encoded).digest();
    const actualSig = Buffer.from(sig, "base64url");
    if (
      expectedSig.length !== actualSig.length ||
      !timingSafeEqual(expectedSig, actualSig)
    ) {
      return null;
    }

    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<GoogleOAuthStatePayload>;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      !parsed.userId.trim() ||
      (parsed.feature !== "gmail" && parsed.feature !== "calendar") ||
      typeof parsed.nonce !== "string" ||
      !parsed.nonce.trim() ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    const nowMs = opts?.nowMs ?? Date.now();
    if (parsed.exp <= nowMs) {
      return null;
    }

    return {
      userId: parsed.userId,
      feature: parsed.feature,
      nonce: parsed.nonce,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function getRequestOrigin(request: Request): string {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost) {
    const proto = forwardedProto === "http" ? "http" : "https";
    return `${proto}://${forwardedHost}`;
  }
  const url = new URL(request.url);
  return url.origin;
}

/** Builds the incremental consent URL for Google OAuth2. */
export function buildGoogleAuthUrl({
  origin,
  feature,
  state,
  loginHint,
  clientId,
}: {
  origin: string;
  feature: GoogleFeature;
  state: string;
  loginHint?: string | null;
  clientId?: string;
}): string {
  const resolvedClientId =
    clientId?.trim() || process.env.AUTH_GOOGLE_ID?.trim();
  if (!resolvedClientId) {
    throw new IntegrationError(
      "not_configured",
      "AUTH_GOOGLE_ID is not configured."
    );
  }
  const params = new URLSearchParams({
    client_id: resolvedClientId,
    redirect_uri: `${origin}/api/integrations/google/callback`,
    response_type: "code",
    scope: FEATURE_SCOPES[feature].join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  if (loginHint?.trim()) {
    params.set("login_hint", loginHint.trim());
  }
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2 || !parts[1]) return null;
    const json = Buffer.from(parts[1], "base64url").toString("utf8");
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export type GoogleCallbackResult =
  | { ok: true; googleEmail: string; grantedScopes: string[] }
  | {
      ok: false;
      errorCode:
        | "not_configured"
        | "token_exchange_failed"
        | "scope_missing"
        | "email_unverified";
    };

/** Exchanges authorization code, validates scopes & Google email, and stores encrypted tokens. */
export async function completeGoogleOAuthCallback({
  store = getStore(),
  userId,
  code,
  origin,
  feature,
  fetchFn = fetch,
  clientId,
  clientSecret,
  authSecret,
  nowMs = Date.now(),
}: {
  store?: OverlapStore;
  userId: string;
  code: string;
  origin: string;
  feature: GoogleFeature;
  fetchFn?: FetchLike;
  clientId?: string;
  clientSecret?: string;
  authSecret?: string;
  nowMs?: number;
}): Promise<GoogleCallbackResult> {
  let creds: { clientId: string; clientSecret: string };
  try {
    creds = requireGoogleClientCreds(clientId, clientSecret);
    requireAuthSecret(authSecret);
  } catch {
    return { ok: false, errorCode: "not_configured" };
  }

  const tokenRes = await fetchFn(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: `${origin}/api/integrations/google/callback`,
      grant_type: "authorization_code",
    }).toString(),
  });

  if (!tokenRes.ok) {
    return { ok: false, errorCode: "token_exchange_failed" };
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    id_token?: string;
  };

  if (!tokenJson.access_token) {
    return { ok: false, errorCode: "token_exchange_failed" };
  }

  const returnedScopes = (tokenJson.scope ?? "")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const existing = await store.getIntegration(userId, "google");
  const mergedScopes = Array.from(
    new Set([...(existing?.grantedScopes ?? []), ...returnedScopes])
  );

  const requiredScopes = FEATURE_REQUIRED_SCOPES[feature];
  const hasAllRequired = requiredScopes.every((req) =>
    returnedScopes.includes(req)
  );
  if (!hasAllRequired) {
    return { ok: false, errorCode: "scope_missing" };
  }

  let googleEmail: string | null = null;
  let emailVerified: boolean | undefined;

  if (tokenJson.id_token) {
    const claims = decodeJwtPayload(tokenJson.id_token);
    if (claims && typeof claims.email === "string") {
      googleEmail = claims.email.trim().toLowerCase();
      if (typeof claims.email_verified === "boolean") {
        emailVerified = claims.email_verified;
      }
    }
  }

  if (!googleEmail) {
    const userInfoRes = await fetchFn(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (userInfoRes.ok) {
      const info = (await userInfoRes.json()) as {
        email?: string;
        email_verified?: boolean;
      };
      if (typeof info.email === "string" && info.email.trim()) {
        googleEmail = info.email.trim().toLowerCase();
      }
      if (typeof info.email_verified === "boolean") {
        emailVerified = info.email_verified;
      }
    }
  }

  if (!googleEmail || emailVerified === false) {
    return { ok: false, errorCode: "email_unverified" };
  }

  const expiresInSeconds =
    typeof tokenJson.expires_in === "number" && tokenJson.expires_in > 0
      ? tokenJson.expires_in
      : 3600;
  const expiresAt = new Date(nowMs + expiresInSeconds * 1000).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const accessTokenEncrypted = encryptToken(tokenJson.access_token, authSecret);
  const refreshTokenEncrypted = tokenJson.refresh_token
    ? encryptToken(tokenJson.refresh_token, authSecret)
    : existing?.refreshTokenEncrypted ?? null;

  await store.saveIntegration(userId, {
    id: existing?.id ?? randomUUID(),
    userId,
    provider: "google",
    grantedScopes: mergedScopes,
    accessTokenEncrypted,
    refreshTokenEncrypted,
    expiresAt,
    googleEmail,
    status: "connected",
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  });

  return { ok: true, googleEmail, grantedScopes: mergedScopes };
}

/** Marks an existing Google integration as revoked. */
export async function markGoogleIntegrationRevoked(
  userId: string,
  store: OverlapStore = getStore(),
  nowMs = Date.now()
): Promise<void> {
  const existing = await store.getIntegration(userId, "google");
  if (!existing) return;
  await store.saveIntegration(userId, {
    ...existing,
    status: "revoked",
    updatedAt: new Date(nowMs).toISOString(),
  });
}

/**
 * Returns a valid Google OAuth access token for `requiredScope`, refreshing
 * automatically when <60s remain. Marks integration `revoked` and throws
 * `IntegrationError("reconnect_required")` on `invalid_grant` or `401`.
 */
export async function getAccessToken(
  userId: string,
  requiredScope: string,
  opts?: {
    store?: OverlapStore;
    fetchFn?: FetchLike;
    clientId?: string;
    clientSecret?: string;
    authSecret?: string;
    nowMs?: number;
  }
): Promise<string> {
  const store = opts?.store ?? getStore();
  const fetchFn = resolveGoogleFetch(opts?.fetchFn);
  const nowMs = opts?.nowMs ?? Date.now();
  const featureLabel =
    requiredScope === CALENDAR_EVENTS_SCOPE ? "Google Calendar" : "Gmail";

  const integration = await store.getIntegration(userId, "google");
  if (!integration) {
    throw new IntegrationError(
      "not_connected",
      `Connect ${featureLabel} in Settings first.`
    );
  }
  if (integration.status === "revoked") {
    throw new IntegrationError(
      "reconnect_required",
      `Your ${featureLabel} connection was revoked. Reconnect in Settings.`
    );
  }
  if (!integration.grantedScopes.includes(requiredScope)) {
    throw new IntegrationError(
      "scope_missing",
      `${featureLabel} permissions are missing. Reconnect in Settings.`
    );
  }

  const expiresAtMs = integration.expiresAt
    ? new Date(integration.expiresAt).getTime()
    : 0;
  if (expiresAtMs - nowMs >= TOKEN_REFRESH_BUFFER_MS) {
    return decryptToken(integration.accessTokenEncrypted, opts?.authSecret);
  }

  if (!integration.refreshTokenEncrypted) {
    await markGoogleIntegrationRevoked(userId, store, nowMs);
    throw new IntegrationError(
      "reconnect_required",
      `${featureLabel} session expired without a refresh token. Reconnect in Settings.`
    );
  }

  const creds = isFakeGoogleEnabled()
    ? { clientId: "fake-client-id", clientSecret: "fake-client-secret" }
    : requireGoogleClientCreds(opts?.clientId, opts?.clientSecret);
  const refreshToken = decryptToken(
    integration.refreshTokenEncrypted,
    opts?.authSecret
  );

  let res: Response;
  try {
    res = await fetchFn(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
  } catch {
    throw new IntegrationError(
      "refresh_failed",
      "Could not reach Google to refresh your token."
    );
  }

  let data: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    data = {};
  }

  if (res.status === 401 || data.error === "invalid_grant") {
    await markGoogleIntegrationRevoked(userId, store, nowMs);
    throw new IntegrationError(
      "reconnect_required",
      "Gmail access was revoked or expired. Reconnect in Settings."
    );
  }

  if (!res.ok || !data.access_token) {
    throw new IntegrationError(
      "refresh_failed",
      "Could not refresh your Gmail token. Please try again."
    );
  }

  const expiresIn =
    typeof data.expires_in === "number" && data.expires_in > 0
      ? data.expires_in
      : 3600;
  const refreshedScopes = data.scope
    ? Array.from(
        new Set([
          ...integration.grantedScopes,
          ...data.scope.split(/\s+/).filter(Boolean),
        ])
      )
    : integration.grantedScopes;

  await store.saveIntegration(userId, {
    ...integration,
    grantedScopes: refreshedScopes,
    accessTokenEncrypted: encryptToken(data.access_token, opts?.authSecret),
    refreshTokenEncrypted: data.refresh_token
      ? encryptToken(data.refresh_token, opts?.authSecret)
      : integration.refreshTokenEncrypted,
    expiresAt: new Date(nowMs + expiresIn * 1000).toISOString(),
    status: "connected",
    updatedAt: new Date(nowMs).toISOString(),
  });

  return data.access_token;
}

/** Revokes stored Google tokens at Google and deletes the stored integration record. */
export async function disconnectGoogleIntegration(
  userId: string,
  opts?: {
    store?: OverlapStore;
    fetchFn?: FetchLike;
    authSecret?: string;
  }
): Promise<{ disconnected: boolean; revokedAtGoogle: boolean }> {
  const store = opts?.store ?? getStore();
  const fetchFn = resolveGoogleFetch(opts?.fetchFn);

  const existing = await store.getIntegration(userId, "google");
  if (!existing) {
    return { disconnected: false, revokedAtGoogle: false };
  }

  let tokenToRevoke: string | null = null;
  try {
    if (existing.refreshTokenEncrypted) {
      tokenToRevoke = decryptToken(
        existing.refreshTokenEncrypted,
        opts?.authSecret
      );
    } else if (existing.accessTokenEncrypted) {
      tokenToRevoke = decryptToken(
        existing.accessTokenEncrypted,
        opts?.authSecret
      );
    }
  } catch {
    tokenToRevoke = null;
  }

  let revokedAtGoogle = false;
  if (tokenToRevoke) {
    try {
      const res = await fetchFn(GOOGLE_REVOKE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: tokenToRevoke }).toString(),
      });
      revokedAtGoogle = res.ok;
    } catch {
      revokedAtGoogle = false;
    }
  }

  await store.deleteIntegration(userId, "google");
  return { disconnected: true, revokedAtGoogle };
}

/** Returns a safe summary of the user's Google integration (never exposes tokens). */
export function sanitizeIntegrationForClient(
  integration: UserIntegration | null
) {
  if (!integration) {
    return null;
  }
  return {
    provider: integration.provider,
    status: integration.status,
    googleEmail: integration.googleEmail,
    grantedScopes: integration.grantedScopes,
    gmailConnected:
      integration.status === "connected" &&
      integration.grantedScopes.includes(GMAIL_SEND_SCOPE) &&
      integration.grantedScopes.includes(GMAIL_METADATA_SCOPE),
    calendarConnected:
      integration.status === "connected" &&
      integration.grantedScopes.includes(CALENDAR_EVENTS_SCOPE),
    updatedAt: integration.updatedAt,
  };
}
