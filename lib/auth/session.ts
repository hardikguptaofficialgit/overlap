import { redirect } from "next/navigation";
import { apiError } from "@/lib/api-error";
import { auth } from "./index";

export interface SessionUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
}

/** Returns the signed-in user from Auth.js session, or null if unauthenticated. */
export async function getCurrentUser(): Promise<SessionUser | null> {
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
}

/**
 * Defense-in-depth session guard for Server Components and pages.
 * Redirects unauthenticated requests to /sign-in.
 */
export async function requireUser(callbackUrl?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    const target =
      callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")
        ? `/sign-in?callbackUrl=${encodeURIComponent(callbackUrl)}`
        : "/sign-in";
    redirect(target);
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
