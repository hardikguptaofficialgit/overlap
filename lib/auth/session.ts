import { redirect } from "next/navigation";
import { apiError } from "@/lib/api-error";
import { getStore } from "@/lib/store";
import { sanitizeCallbackUrl } from "./callback";
import { auth } from "./index";

export interface SessionUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
}

/**
 * Returns the signed-in user from Auth.js session, or null if unauthenticated.
 * Never throws on expired, malformed, or missing-secret sessions.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    const session = await auth();
    const user = session?.user;
    if (!user?.id) {
      return null;
    }
    return {
      id: user.id,
      email: user.email ?? null,
      name: user.name ?? null,
      image: user.image ?? null,
    };
  } catch {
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
  return profile ? "/matches" : "/start";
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
