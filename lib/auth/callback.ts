export const DEFAULT_CALLBACK_URL = "/matches";
export const SIGN_OUT_REDIRECT_TO = "/";

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const ENCODED_CONTROL_REGEX = /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i;
const ENCODED_BACKSLASH_REGEX = /%5c/i;
const ENCODED_LEADING_SLASH_REGEX = /^\/(?:%2f|%5c)/i;
const SCHEME_PREFIX_REGEX = /^[a-z][a-z0-9+.-]*:/i;

function normalizeOrigin(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isAllowedAbsoluteOrigin(
  candidateOrigin: string,
  baseOrigin?: string | null
): boolean {
  const allowed = new Set<string>();
  const explicit = normalizeOrigin(baseOrigin);
  if (explicit) allowed.add(explicit);

  const envAuthUrl = normalizeOrigin(
    process.env.AUTH_URL ?? process.env.NEXTAUTH_URL
  );
  if (envAuthUrl) allowed.add(envAuthUrl);

  return allowed.has(candidateOrigin);
}

function validateRelativePath(candidate: string): string | null {
  if (!candidate || CONTROL_CHAR_REGEX.test(candidate)) {
    return null;
  }
  if (
    candidate.includes("\\") ||
    ENCODED_BACKSLASH_REGEX.test(candidate) ||
    ENCODED_CONTROL_REGEX.test(candidate)
  ) {
    return null;
  }
  if (
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.startsWith("/\\") ||
    ENCODED_LEADING_SLASH_REGEX.test(candidate)
  ) {
    return null;
  }

  let decodedFull: string;
  try {
    decodedFull = decodeURIComponent(candidate);
  } catch {
    return null;
  }

  if (
    CONTROL_CHAR_REGEX.test(decodedFull) ||
    decodedFull.includes("\\") ||
    decodedFull.startsWith("//") ||
    decodedFull.startsWith("/\\")
  ) {
    return null;
  }

  // Catch double-encoded leading slashes like /%252f%252fevil.com
  const pathBeforeQuery = candidate.split(/[?#]/, 1)[0] ?? "";
  let decodedPath = pathBeforeQuery;
  for (let i = 0; i < 2; i += 1) {
    try {
      const next = decodeURIComponent(decodedPath);
      if (next.startsWith("//") || next.startsWith("/\\") || next.includes("\\")) {
        return null;
      }
      if (next === decodedPath) break;
      decodedPath = next;
    } catch {
      return null;
    }
  }

  try {
    const sentinel = "https://overlap.invalid";
    const parsed = new URL(candidate, sentinel);
    if (parsed.origin !== sentinel) {
      return null;
    }
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

/**
 * Sanitizes a callback/redirect URL to prevent open redirects.
 * Allows only same-origin relative paths starting with a single "/"
 * or absolute http(s) URLs matching baseOrigin/AUTH_URL (converted to path).
 */
export function sanitizeCallbackUrl(
  raw?: string | null,
  baseOrigin?: string | null
): string {
  if (typeof raw !== "string") {
    return DEFAULT_CALLBACK_URL;
  }

  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) {
    return DEFAULT_CALLBACK_URL;
  }

  if (
    trimmed.includes("\\") ||
    ENCODED_BACKSLASH_REGEX.test(trimmed) ||
    ENCODED_CONTROL_REGEX.test(trimmed)
  ) {
    return DEFAULT_CALLBACK_URL;
  }

  if (SCHEME_PREFIX_REGEX.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return DEFAULT_CALLBACK_URL;
      }
      if (!isAllowedAbsoluteOrigin(parsed.origin, baseOrigin)) {
        return DEFAULT_CALLBACK_URL;
      }
      const relative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return validateRelativePath(relative) ?? DEFAULT_CALLBACK_URL;
    } catch {
      return DEFAULT_CALLBACK_URL;
    }
  }

  return validateRelativePath(trimmed) ?? DEFAULT_CALLBACK_URL;
}

/**
 * Auth.js `callbacks.redirect` helper: allows same-origin relative paths
 * (including "/") and rejects external or unsafe URLs.
 */
export function resolveAuthRedirectUrl({
  url,
  baseUrl,
}: {
  url: string;
  baseUrl: string;
}): string {
  const safePath = sanitizeCallbackUrl(url, baseUrl);
  return new URL(safePath, baseUrl).toString();
}
