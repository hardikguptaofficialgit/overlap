import type { NextAuthRequest } from "next-auth";
import {
  type NextFetchEvent,
  type NextMiddleware,
  type NextRequest,
  NextResponse,
} from "next/server";
import { auth } from "@/lib/auth";
import {
  decodeSessionUserFromCookies,
  hasSessionCookie,
} from "@/lib/auth/cookies";
import {
  decideProxyAction,
  isPublicPath,
  isServerActionRequest,
  isSignInAliasPath,
} from "@/lib/auth/gating";
import { resolveSignedInRedirectPath } from "@/lib/auth/session";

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
    method: request.method,
    isServerAction: request.headers.has("next-action"),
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
  async (request: NextAuthRequest, _event: NextFetchEvent) => {
    void _event;
    let isAuthenticated = Boolean(request.auth?.user);
    if (!isAuthenticated) {
      const fallbackUser = await decodeSessionUserFromCookies(
        request.cookies.getAll()
      );
      isAuthenticated = Boolean(fallbackUser?.id);
    }
    return toProxyResponse(request, isAuthenticated);
  }
);

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname, search } = request.nextUrl;

  if (isSignInAliasPath(pathname)) {
    const target = request.nextUrl.clone();
    target.pathname = "/sign-in";
    target.search = search;
    return NextResponse.redirect(target);
  }

  if (
    isServerActionRequest(
      request.method,
      request.headers.has("next-action")
    )
  ) {
    return NextResponse.next();
  }

  const cookies = request.cookies.getAll();

  if (
    (pathname === "/" || pathname === "/sign-in") &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    if (hasSessionCookie(cookies)) {
      const user = await decodeSessionUserFromCookies(cookies);
      if (user) {
        const rawCallback =
          pathname === "/sign-in"
            ? request.nextUrl.searchParams.get("callbackUrl")
            : undefined;
        let destination = "/matches";
        try {
          destination = await resolveSignedInRedirectPath(user.id, rawCallback);
        } catch (err) {
          console.error(
            "[auth] proxy redirect path error:",
            err instanceof Error ? err.message : String(err)
          );
        }
        return NextResponse.redirect(new URL(destination, request.nextUrl));
      }
    }
    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (!hasSessionCookie(cookies)) {
    return toProxyResponse(request, false);
  }

  return authProxy(request, event);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2)$).*)",
  ],
};
