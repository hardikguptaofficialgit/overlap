import { decode } from "next-auth/jwt";

export interface SessionUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
}

export interface CookieLike {
  name: string;
  value?: string;
}

export const SESSION_COOKIE_BASE_NAMES = [
  "__Secure-authjs.session-token",
  "authjs.session-token",
  "__Secure-next-auth.session-token",
  "next-auth.session-token",
] as const;

export const CALLBACK_COOKIE_BASE_NAMES = [
  "__Secure-authjs.callback-url",
  "authjs.callback-url",
] as const;

const CHUNK_SUFFIX_REGEX = /^\d+$/;
const DEFAULT_CHUNK_COUNT_TO_CLEAR = 4;

/** Returns true if the cookie name is an Auth.js/NextAuth session token or numeric chunk. */
export function isSessionCookieName(name: string): boolean {
  for (const base of SESSION_COOKIE_BASE_NAMES) {
    if (name === base) {
      return true;
    }
    if (name.startsWith(`${base}.`)) {
      const suffix = name.slice(base.length + 1);
      if (CHUNK_SUFFIX_REGEX.test(suffix)) {
        return true;
      }
    }
  }
  return false;
}

/** Returns true when at least one non-empty Auth.js session cookie (or chunk) is present. */
export function hasSessionCookie(cookies: ReadonlyArray<CookieLike>): boolean {
  return cookies.some(
    ({ name, value }) => Boolean(value) && isSessionCookieName(name)
  );
}

/**
 * Returns the deduplicated list of session cookie names to clear on sign-out,
 * covering secure/non-secure variants, chunked `.0`/`.1`... variants, and any
 * extra chunked session cookies present on the incoming request.
 */
export function getSessionCookieNamesToClear(
  presentCookieNames: ReadonlyArray<string> = [],
  chunkCount = DEFAULT_CHUNK_COUNT_TO_CLEAR
): string[] {
  const names = new Set<string>();

  for (const base of SESSION_COOKIE_BASE_NAMES) {
    names.add(base);
    for (let index = 0; index < chunkCount; index += 1) {
      names.add(`${base}.${index}`);
    }
  }

  for (const name of presentCookieNames) {
    if (isSessionCookieName(name)) {
      names.add(name);
    }
  }

  return Array.from(names);
}

/** Returns all auth session + callback-url cookie names to expire on sign-out. */
export function getAllSignOutCookieNames(
  presentCookieNames: ReadonlyArray<string> = []
): string[] {
  const names = new Set<string>(
    getSessionCookieNamesToClear(presentCookieNames)
  );
  for (const name of CALLBACK_COOKIE_BASE_NAMES) {
    names.add(name);
  }
  return Array.from(names);
}

/** Returns expiration cookie attributes matching secure vs non-secure cookie prefixes. */
export function getCookieClearOptions(cookieName: string) {
  const secure =
    cookieName.startsWith("__Secure-") || cookieName.startsWith("__Host-");
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    path: "/",
    secure,
    maxAge: 0,
    expires: new Date(0),
  };
}

/** Formats a Set-Cookie deletion header value for a given cookie name. */
export function serializeClearedCookieHeader(cookieName: string): string {
  const opts = getCookieClearOptions(cookieName);
  const parts = [
    `${cookieName}=`,
    `Max-Age=${opts.maxAge}`,
    `Expires=${opts.expires.toUTCString()}`,
    `Path=${opts.path}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (opts.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

/** Reassembles an Auth.js session token from either a single cookie or sorted `.N` chunks. */
export function reassembleSessionCookie(
  cookies: ReadonlyArray<CookieLike>,
  baseName: string
): string | null {
  let exactValue: string | null = null;
  const chunks: Array<{ index: number; value: string }> = [];

  for (const { name, value } of cookies) {
    if (!value) continue;
    if (name === baseName) {
      exactValue = value;
      continue;
    }
    if (name.startsWith(`${baseName}.`)) {
      const suffix = name.slice(baseName.length + 1);
      if (CHUNK_SUFFIX_REGEX.test(suffix)) {
        chunks.push({ index: Number.parseInt(suffix, 10), value });
      }
    }
  }

  if (exactValue) {
    return exactValue;
  }
  if (chunks.length === 0) {
    return null;
  }

  chunks.sort((a, b) => a.index - b.index);
  return chunks.map((chunk) => chunk.value).join("");
}

/** Resolves configured Auth.js JWT secrets without throwing when unset. */
export function resolveAuthSecrets(explicitSecret?: string): string[] {
  if (explicitSecret?.trim()) {
    return [explicitSecret.trim()];
  }

  const secrets: string[] = [];
  for (const envKey of [
    "AUTH_SECRET",
    "NEXTAUTH_SECRET",
    "AUTH_SECRET_1",
    "AUTH_SECRET_2",
    "AUTH_SECRET_3",
  ]) {
    const val = process.env[envKey]?.trim();
    if (val && !secrets.includes(val)) {
      secrets.push(val);
    }
  }
  return secrets;
}

/**
 * Decodes an Auth.js JWT session from request cookies across both `__Secure-`
 * and plain cookie names (including chunked `.0`/`.1` variants).
 * Never throws on malformed, expired, or unsigned cookies.
 */
export async function decodeSessionUserFromCookies(
  cookies: ReadonlyArray<CookieLike>,
  explicitSecret?: string
): Promise<SessionUser | null> {
  const secrets = resolveAuthSecrets(explicitSecret);
  if (secrets.length === 0 || cookies.length === 0) {
    return null;
  }

  const secretParam = secrets.length === 1 ? secrets[0]! : secrets;

  for (const salt of SESSION_COOKIE_BASE_NAMES) {
    const token = reassembleSessionCookie(cookies, salt);
    if (!token) continue;

    try {
      const payload = await decode({
        token,
        secret: secretParam,
        salt,
      });
      if (!payload) continue;

      if (typeof payload.exp === "number" && payload.exp * 1000 <= Date.now()) {
        continue;
      }

      const userId =
        typeof payload.userId === "string" && payload.userId
          ? payload.userId
          : typeof payload.sub === "string" && payload.sub
            ? payload.sub
            : null;
      if (!userId) continue;

      const image =
        typeof payload.picture === "string"
          ? payload.picture
          : typeof payload.image === "string"
            ? payload.image
            : null;

      return {
        id: userId,
        email: typeof payload.email === "string" ? payload.email : null,
        name: typeof payload.name === "string" ? payload.name : null,
        image,
      };
    } catch {
      // Invalid or tampered JWE for this salt; fail closed without throwing.
      continue;
    }
  }

  return null;
}
