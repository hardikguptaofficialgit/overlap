import type { NextAuthRequest } from "next-auth";
import {
  type NextFetchEvent,
  type NextMiddleware,
  type NextRequest,
  NextResponse,
} from "next/server";
import { auth } from "@/lib/auth";

const authProxy: NextMiddleware = auth(
  (request: NextAuthRequest, _event: NextFetchEvent) => {
    void _event;
    const { pathname, search } = request.nextUrl;

    if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) {
      return NextResponse.next();
    }

    if (!request.auth?.user) {
      if (pathname.startsWith("/api/")) {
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

      const signInUrl = request.nextUrl.clone();
      signInUrl.pathname = "/sign-in";
      signInUrl.search = "";
      const callbackUrl = `${pathname}${search}`;
      if (callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")) {
        signInUrl.searchParams.set("callbackUrl", callbackUrl);
      }
      return NextResponse.redirect(signInUrl);
    }

    return NextResponse.next();
  }
);

export function proxy(request: NextRequest, event: NextFetchEvent) {
  return authProxy(request, event);
}

export const config = {
  matcher: [
    "/start",
    "/start/:path*",
    "/matches",
    "/matches/:path*",
    "/background",
    "/background/:path*",
    "/people",
    "/people/:path*",
    "/companies",
    "/companies/:path*",
    "/emails",
    "/emails/:path*",
    "/track",
    "/track/:path*",
    "/api/:path*",
  ],
};
