import { NextRequest } from "next/server";
import { handlers } from "@/lib/auth";
import { sanitizeCallbackUrl } from "@/lib/auth/callback";
import {
  getAllSignOutCookieNames,
  serializeClearedCookieHeader,
} from "@/lib/auth/cookies";

function isSignOutRoute(request: NextRequest): boolean {
  return request.nextUrl.pathname === "/api/auth/signout";
}

function appendClearedSignOutCookies(
  response: Response,
  presentCookieNames: ReadonlyArray<string>
): Response {
  const headers = new Headers(response.headers);
  const existingSetCookies = new Set(headers.getSetCookie?.() ?? []);

  for (const name of getAllSignOutCookieNames(presentCookieNames)) {
    const headerValue = serializeClearedCookieHeader(name);
    if (!existingSetCookies.has(headerValue)) {
      headers.append("set-cookie", headerValue);
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function GET(request: NextRequest) {
  if (isSignOutRoute(request) && !request.nextUrl.searchParams.has("callbackUrl")) {
    const rewrittenUrl = new URL(request.url);
    rewrittenUrl.searchParams.set("callbackUrl", "/");
    const rewrittenRequest = new NextRequest(rewrittenUrl, {
      headers: request.headers,
      method: request.method,
    });
    return handlers.GET(rewrittenRequest);
  }

  return handlers.GET(request);
}

export async function POST(request: NextRequest) {
  if (!isSignOutRoute(request)) {
    return handlers.POST(request);
  }

  const presentCookieNames = request.cookies.getAll().map((c) => c.name);
  const contentType = request.headers.get("content-type") ?? "";
  let forwardedRequest = request;

  if (contentType.includes("application/x-www-form-urlencoded")) {
    const rawBody = await request.text();
    const params = new URLSearchParams(rawBody);
    const currentCallback = params.get("callbackUrl");
    if (!currentCallback) {
      params.set("callbackUrl", "/");
    } else {
      params.set(
        "callbackUrl",
        sanitizeCallbackUrl(currentCallback, request.nextUrl.origin)
      );
    }
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    forwardedRequest = new NextRequest(request.url, {
      method: request.method,
      headers,
      body: params.toString(),
    });
  } else if (contentType.includes("application/json")) {
    const rawBody = await request.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    const currentCallback =
      typeof parsed.callbackUrl === "string" ? parsed.callbackUrl : null;
    const safeCallback = currentCallback
      ? sanitizeCallbackUrl(currentCallback, request.nextUrl.origin)
      : "/";
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    forwardedRequest = new NextRequest(request.url, {
      method: request.method,
      headers,
      body: JSON.stringify({ ...parsed, callbackUrl: safeCallback }),
    });
  }

  const response = await handlers.POST(forwardedRequest);
  return appendClearedSignOutCookies(response, presentCookieNames);
}
