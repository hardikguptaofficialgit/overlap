export interface GitHubEmailRecord {
  email: string;
  primary: boolean;
  verified: boolean;
  visibility?: string | null;
}

export type OAuthSignInDecision =
  | {
      allowed: true;
      email: string;
    }
  | {
      allowed: false;
      error: "OAuthAccountNotLinked";
      redirectUrl: "/sign-in?error=OAuthAccountNotLinked";
    };

export const LINKING_ERROR_REDIRECT =
  "/sign-in?error=OAuthAccountNotLinked" as const;

function normalizeEmail(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || !trimmed.includes("@")) return null;
  return trimmed;
}

/**
 * Selects the verified primary email from GitHub's /user/emails payload.
 * Rejects if a primary email exists and is unverified, or if no verified email exists.
 */
export function pickVerifiedGitHubEmail(
  emails: GitHubEmailRecord[] | null | undefined
): string | null {
  if (!Array.isArray(emails) || emails.length === 0) {
    return null;
  }

  const primary = emails.find((entry) => entry && entry.primary === true);
  if (primary) {
    if (primary.verified !== true) {
      return null;
    }
    return normalizeEmail(primary.email);
  }

  const verifiedFallback = emails.find(
    (entry) => entry && entry.verified === true && normalizeEmail(entry.email)
  );
  return verifiedFallback ? normalizeEmail(verifiedFallback.email) : null;
}

export interface EvaluateOAuthSignInInput {
  provider?: string | null;
  email?: string | null;
  googleEmailVerified?: unknown;
  githubEmails?: GitHubEmailRecord[] | null;
}

/**
 * Pure policy check for safe OAuth sign-in and verified-email account linking.
 */
export function evaluateOAuthSignIn(
  input: EvaluateOAuthSignInInput
): OAuthSignInDecision {
  const provider = input.provider?.trim().toLowerCase() ?? "";

  if (provider === "google") {
    const email = normalizeEmail(input.email);
    if (input.googleEmailVerified === true && email) {
      return { allowed: true, email };
    }
    return {
      allowed: false,
      error: "OAuthAccountNotLinked",
      redirectUrl: LINKING_ERROR_REDIRECT,
    };
  }

  if (provider === "github") {
    const verifiedEmail = pickVerifiedGitHubEmail(input.githubEmails);
    if (verifiedEmail) {
      return { allowed: true, email: verifiedEmail };
    }
    return {
      allowed: false,
      error: "OAuthAccountNotLinked",
      redirectUrl: LINKING_ERROR_REDIRECT,
    };
  }

  const fallbackEmail = normalizeEmail(input.email);
  if (fallbackEmail) {
    return { allowed: true, email: fallbackEmail };
  }

  return {
    allowed: false,
    error: "OAuthAccountNotLinked",
    redirectUrl: LINKING_ERROR_REDIRECT,
  };
}
