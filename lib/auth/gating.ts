import { sanitizeCallbackUrl } from "./callback";

const PUBLIC_EXACT_PATHS = new Set<string>([
  "/",
  "/sign-in",
  "/privacy",
  "/terms",
  "/favicon.ico",
  "/robots.txt",
  "/sitemap.xml",
]);

const STATIC_PREFIXES = ["/_next/"];

const STATIC_EXTENSIONS = [
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".css",
  ".js",
  ".map",
  ".woff",
  ".woff2",
];

/** Returns true for /signin alias so it redirects to /sign-in preserving query. */
export function isSignInAliasPath(pathname: string): boolean {
  return pathname === "/signin";
}

/** Explicit public allowlist; every other route is protected by default. */
export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) {
    return true;
  }

  if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) {
    return true;
  }

  if (STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }

  const lower = pathname.toLowerCase();
  if (STATIC_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return true;
  }

  return false;
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export type ProxyGateDecision =
  | { action: "next" }
  | { action: "unauthorized" }
  | { action: "redirect"; location: string };

/**
 * Pure request gating decision used by Next 16 proxy.ts and unit tests.
 */
export function decideProxyAction(input: {
  pathname: string;
  search?: string;
  isAuthenticated: boolean;
  baseOrigin?: string | null;
}): ProxyGateDecision {
  const { pathname, search = "", isAuthenticated, baseOrigin } = input;

  if (isSignInAliasPath(pathname)) {
    return {
      action: "redirect",
      location: `/sign-in${search}`,
    };
  }

  if (isPublicPath(pathname)) {
    return { action: "next" };
  }

  if (isAuthenticated) {
    return { action: "next" };
  }

  if (isApiPath(pathname)) {
    return { action: "unauthorized" };
  }

  const callbackUrl = sanitizeCallbackUrl(`${pathname}${search}`, baseOrigin);
  const params = new URLSearchParams({ callbackUrl });
  return {
    action: "redirect",
    location: `/sign-in?${params.toString()}`,
  };
}
