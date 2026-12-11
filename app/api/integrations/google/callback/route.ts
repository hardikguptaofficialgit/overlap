import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  completeGoogleOAuthCallback,
  GOOGLE_OAUTH_NONCE_COOKIE,
  getRequestOrigin,
  verifyGoogleOAuthState,
} from "@/lib/integrations/google";

function redirectWithCleanup(origin: string, path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, origin));
  response.cookies.set({
    name: GOOGLE_OAUTH_NONCE_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: origin.startsWith("https://"),
  });
  return response;
}

export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const url = new URL(request.url);

  const oauthError = url.searchParams.get("error")?.trim();
  if (oauthError) {
    const code =
      oauthError === "access_denied" ? "access_denied" : "oauth_error";
    return redirectWithCleanup(origin, `/settings?error=${code}`);
  }

  const user = await getCurrentUser();
  if (!user) {
    return redirectWithCleanup(origin, "/sign-in?callbackUrl=/settings");
  }

  const stateParam = url.searchParams.get("state")?.trim() ?? "";
  const codeParam = url.searchParams.get("code")?.trim() ?? "";
  if (!stateParam || !codeParam) {
    return redirectWithCleanup(origin, "/settings?error=invalid_state");
  }

  const cookieStore = await cookies();
  const nonceCookie = cookieStore.get(GOOGLE_OAUTH_NONCE_COOKIE)?.value ?? "";
  const verifiedState = verifyGoogleOAuthState(stateParam);
  if (
    !verifiedState ||
    !nonceCookie ||
    verifiedState.nonce !== nonceCookie ||
    verifiedState.userId !== user.id
  ) {
    return redirectWithCleanup(origin, "/settings?error=invalid_state");
  }

  const result = await completeGoogleOAuthCallback({
    userId: user.id,
    code: codeParam,
    origin,
    feature: verifiedState.feature,
  });

  if (!result.ok) {
    return redirectWithCleanup(origin, `/settings?error=${result.errorCode}`);
  }

  const params = new URLSearchParams({ connected: verifiedState.feature });
  if (
    user.email &&
    result.googleEmail.toLowerCase() !== user.email.trim().toLowerCase()
  ) {
    params.set("email_mismatch", "1");
  }
  return redirectWithCleanup(origin, `/settings?${params.toString()}`);
}
