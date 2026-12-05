export interface AuthCapabilities {
  google: boolean;
  github: boolean;
  devLogin: boolean;
}

export function isGoogleConfigured(): boolean {
  return Boolean(
    process.env.AUTH_GOOGLE_ID?.trim() &&
      process.env.AUTH_GOOGLE_SECRET?.trim()
  );
}

export function isGitHubConfigured(): boolean {
  return Boolean(
    process.env.AUTH_GITHUB_ID?.trim() &&
      process.env.AUTH_GITHUB_SECRET?.trim()
  );
}

/**
 * Dev-only credentials login. Impossible to enable when NODE_ENV === "production".
 */
export function isDevLoginEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.ALLOW_DEV_LOGIN === "true"
  );
}

export function getAuthCapabilities(): AuthCapabilities {
  return {
    google: isGoogleConfigured(),
    github: isGitHubConfigured(),
    devLogin: isDevLoginEnabled(),
  };
}
