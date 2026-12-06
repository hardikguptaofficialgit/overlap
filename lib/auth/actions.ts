"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/lib/auth";
import { sanitizeCallbackUrl, SIGN_OUT_REDIRECT_TO } from "./callback";
import { isGitHubConfigured, isGoogleConfigured } from "./capabilities";
import {
  getAllSignOutCookieNames,
  getCookieClearOptions,
} from "./cookies";

/** Server action for OAuth sign-in with sanitized same-origin redirectTo. */
export async function signInWithProviderAction(formData: FormData) {
  const provider = formData.get("provider");
  if (provider !== "google" && provider !== "github") {
    return;
  }

  const rawCallback = formData.get("callbackUrl");
  const redirectTo = sanitizeCallbackUrl(
    typeof rawCallback === "string" ? rawCallback : undefined
  );

  const configured =
    provider === "google" ? isGoogleConfigured() : isGitHubConfigured();
  if (!configured) {
    redirect(`/sign-in?callbackUrl=${encodeURIComponent(redirectTo)}`);
  }

  await signIn(provider, { redirectTo });
}

/**
 * Server action that clears all Auth.js session cookies (both secure and
 * non-secure plus chunked variants) and redirects to "/".
 */
export async function signOutAction() {
  try {
    await signOut({ redirectTo: SIGN_OUT_REDIRECT_TO, redirect: false });
  } catch (err) {
    console.error(
      "[auth] signOutAction error:",
      err instanceof Error ? err.message : String(err)
    );
  }

  const cookieStore = await cookies();
  const presentNames = cookieStore.getAll().map((cookie) => cookie.name);
  for (const name of getAllSignOutCookieNames(presentNames)) {
    cookieStore.set(name, "", getCookieClearOptions(name));
  }

  redirect(SIGN_OUT_REDIRECT_TO);
}
