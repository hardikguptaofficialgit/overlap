import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { apiError } from "@/lib/api-error";
import { isProfileCompleted } from "@/lib/profile/completion";
import { getStore } from "@/lib/store";
import { sanitizeCallbackUrl } from "./callback";
import {
  decodeSessionUserFromCookies,
  type SessionUser,
} from "./cookies";
import { auth } from "./index";

export type { SessionUser };

/**
 * Returns the signed-in user from Auth.js session or JWT session cookies
 * (supporting both `__Secure-` and plain cookies plus chunked `.0`/`.1`),
 * or null if unauthenticated. Never throws on expired or malformed cookies.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    const session = await auth();
    const user = session?.user;
    if (user?.id) {
      return {
        id: user.id,
        email: user.email ?? null,
        name: user.name ?? null,
        image: user.image ?? null,
      };
    }
  } catch (err) {
    unstable_rethrow(err);
    console.error(
      "[auth] getCurrentUser auth() failed:",
      err instanceof Error ? err.message : String(err)
    );
  }

  try {
    const cookieStore = await cookies();
    return await decodeSessionUserFromCookies(cookieStore.getAll());
  } catch (err) {
    unstable_rethrow(err);
    console.error(
      "[auth] getCurrentUser cookie decode failed:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

/**
 * Resolves the post-auth landing path for a signed-in user based on saved profile.
 */
export async function getSignedInHomePath(
  userId: string
): Promise<"/matches" | "/start"> {
  const profile = await getStore().getProfile(userId);
  return isProfileCompleted(profile) ? "/matches" : "/start";
}

/**
 * Resolves where a signed-in user visiting `/` or `/sign-in` should redirect,
 * honoring a safe non-auth callbackUrl when the user already has a profile.
 */
export async function resolveSignedInRedirectPath(
  userId: string,
  rawCallback?: string | null
): Promise<string> {
  const homePath = await getSignedInHomePath(userId);
  if (homePath === "/start") {
    return "/start";
  }
  if (rawCallback) {
    const callbackUrl = sanitizeCallbackUrl(rawCallback);
    if (
      callbackUrl !== "/sign-in" &&
      callbackUrl !== "/signin" &&
      callbackUrl !== "/"
    ) {
      return callbackUrl;
    }
  }
  return "/matches";
}

/**
 * Defense-in-depth session guard for Server Components and pages.
 * Redirects unauthenticated requests to /sign-in with sanitized callbackUrl.
 */
export async function requireUser(callbackUrl?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (callbackUrl) {
      const safe = sanitizeCallbackUrl(callbackUrl);
      redirect(`/sign-in?callbackUrl=${encodeURIComponent(safe)}`);
    }
    redirect("/sign-in");
  }
  return user;
}

/**
 * Defense-in-depth session guard for API Route Handlers.
 * Returns a 401 JSON error response instead of redirecting.
 */
export async function requireApiUser(): Promise<
  | { user: SessionUser; errorResponse?: never }
  | { user?: never; errorResponse: Response }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      errorResponse: apiError(
        401,
        "UNAUTHORIZED",
        "Authentication required."
      ),
    };
  }
  return { user };
}
