export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "That email is already used with another sign-in method, or your provider email is not verified yet.",
  AccessDenied:
    "Sign-in was cancelled or access was denied. Try again when ready.",
  Configuration:
    "Sign-in is not configured properly on this server right now.",
  Verification:
    "That sign-in link has expired or was already used. Request a new one.",
  OAuthCallbackError:
    "Could not finish signing in with that provider. Please try again.",
  OAuthSignin:
    "Could not start sign-in with that provider. Please try again.",
  Callback:
    "Something went wrong during sign-in. Please try again.",
  SessionRequired: "Please sign in to open that page.",
  CredentialsSignin: "Please enter a valid email address to sign in.",
  Default: "Could not complete sign-in. Please try again.",
};

/**
 * Maps Auth.js ?error= query codes to plain, user-friendly messages.
 * Returns null when no error code is present.
 */
export function getAuthErrorMessage(
  errorCode?: string | null
): string | null {
  if (typeof errorCode !== "string") {
    return null;
  }
  const trimmed = errorCode.trim();
  if (!trimmed) {
    return null;
  }
  return AUTH_ERROR_MESSAGES[trimmed] ?? AUTH_ERROR_MESSAGES.Default;
}
