import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/session";
import { isFakeGoogleEnabled } from "@/lib/integrations/fake-google";
import {
  buildGoogleAuthUrl,
  connectFakeGoogleFeature,
  GOOGLE_OAUTH_NONCE_COOKIE,
  type GoogleFeature,
  getRequestOrigin,
  isGoogleIntegrationConfigured,
  signGoogleOAuthState,
} from "@/lib/integrations/google";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const url = new URL(request.url);
  const featureParam = url.searchParams.get("feature")?.trim().toLowerCase();
  const feature: GoogleFeature | null =
    featureParam === "gmail" || featureParam === "calendar"
      ? featureParam
      : null;

  const origin = getRequestOrigin(request);
  if (!feature) {
    return NextResponse.redirect(
      new URL("/settings?error=invalid_feature", origin)
    );
  }

  if (isFakeGoogleEnabled()) {
    await connectFakeGoogleFeature({
      userId: user.id,
      userEmail: user.email,
      feature,
    });
    return NextResponse.redirect(
      new URL(`/settings?connected=${feature}`, origin)
    );
  }

  if (!isGoogleIntegrationConfigured()) {
    return NextResponse.redirect(
      new URL("/settings?error=not_configured", origin)
    );
  }

  const { state, nonce } = signGoogleOAuthState({
    userId: user.id,
    feature,
  });

  const authUrl = buildGoogleAuthUrl({
    origin,
    feature,
    state,
    loginHint: user.email,
  });

  const response = NextResponse.redirect(authUrl);
  response.cookies.set({
    name: GOOGLE_OAUTH_NONCE_COOKIE,
    value: nonce,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
    secure: origin.startsWith("https://"),
  });
  return response;
}
