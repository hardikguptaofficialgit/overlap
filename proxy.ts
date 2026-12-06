import type { NextAuthRequest } from "next-auth";
import {
  type NextFetchEvent,
  type NextMiddleware,
  type NextRequest,
  NextResponse,
} from "next/server";
import { auth } from "@/lib/auth";
import {
  decideProxyAction,
  isPublicPath,
  isSignInAliasPath,
} from "@/lib/auth/gating";

const SESSION_COOKIE_PREFIXES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
];

function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some(({ name, value }) => {
    if (!value) return false;
    return SESSION_COOKIE_PREFIXES.some(
      (prefix) => name === prefix || name.startsWith(`${prefix}.`)
    );
  });
}

function toProxyResponse(
  request: NextRequest,
  isAuthenticated: boolean
): NextResponse {
  const { pathname, search, origin } = request.nextUrl;
  const decision = decideProxyAction({
    pathname,
    search,
    isAuthenticated,
    baseOrigin: origin,
  });

  if (decision.action === "next") {
    return NextResponse.next();
  }

  if (decision.action === "unauthorized") {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Authentication required.",
        },
      },
      { status: 401 }
    );
  }

  const redirectUrl = new URL(decision.location, request.nextUrl);
  return NextResponse.redirect(redirectUrl);
}

const authProxy: NextMiddleware = auth(
  (request: NextAuthRequest, _event: NextFetchEvent) => {
    void _event;
    return toProxyResponse(request, Boolean(request.auth?.user));
  }
);

export function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname, search } = request.nextUrl;

  if (isSignInAliasPath(pathname)) {
    const target = request.nextUrl.clone();
    target.pathname = "/sign-in";
    target.search = search;
    return NextResponse.redirect(target);
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (!hasSessionCookie(request)) {
    return toProxyResponse(request, false);
  }

  return authProxy(request, event);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2)$).*)",
  ],
};
