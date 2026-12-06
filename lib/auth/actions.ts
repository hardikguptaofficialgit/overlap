"use server";

import { redirect } from "next/navigation";
import { signIn, signOut } from "@/lib/auth";
import { sanitizeCallbackUrl } from "./callback";
import { isGitHubConfigured, isGoogleConfigured } from "./capabilities";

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

/** Server action that clears the Auth.js session and redirects to "/". */
export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}
