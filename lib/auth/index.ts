import { randomUUID } from "node:crypto";
import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import GitHub, { type GitHubProfile } from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { z } from "zod";
import { getAuthAdapter } from "./adapter";
import { sanitizeCallbackUrl } from "./callback";
import {
  isDevLoginEnabled,
  isGitHubConfigured,
  isGoogleConfigured,
} from "./capabilities";
import {
  type GitHubEmailRecord,
  evaluateOAuthSignIn,
  pickVerifiedGitHubEmail,
} from "./linking";

const devEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
});

async function fetchGitHubEmails(
  accessToken: string
): Promise<GitHubEmailRecord[]> {
  try {
    const res = await fetch("https://api.github.com/user/emails", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "overlap-app",
      },
    });
    if (!res.ok) {
      return [];
    }
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as GitHubEmailRecord[]) : [];
  } catch {
    return [];
  }
}

function resolveTrustHost(): boolean {
  const raw = process.env.AUTH_TRUST_HOST?.trim().toLowerCase();
  if (raw === "false" || raw === "0") {
    return false;
  }
  if (raw === "true" || raw === "1") {
    return true;
  }
  if (process.env.VERCEL || process.env.AUTH_URL || process.env.NEXTAUTH_URL) {
    return true;
  }
  return true;
}

function buildProviders(): NextAuthConfig["providers"] {
  const providers: NextAuthConfig["providers"] = [];

  if (isGoogleConfigured()) {
    providers.push(
      Google({
        clientId: process.env.AUTH_GOOGLE_ID!.trim(),
        clientSecret: process.env.AUTH_GOOGLE_SECRET!.trim(),
        allowDangerousEmailAccountLinking: true,
      })
    );
  }

  if (isGitHubConfigured()) {
    providers.push(
      GitHub({
        clientId: process.env.AUTH_GITHUB_ID!.trim(),
        clientSecret: process.env.AUTH_GITHUB_SECRET!.trim(),
        allowDangerousEmailAccountLinking: true,
        authorization: {
          params: { scope: "read:user user:email" },
        },
        userinfo: {
          url: "https://api.github.com/user",
          async request({
            tokens,
          }: {
            tokens: { access_token?: string };
          }): Promise<GitHubProfile> {
            const accessToken = tokens.access_token ?? "";
            const headers = {
              Authorization: `Bearer ${accessToken}`,
              Accept: "application/vnd.github+json",
              "User-Agent": "overlap-app",
            };
            const [userRes, githubEmails] = await Promise.all([
              fetch("https://api.github.com/user", { headers }),
              accessToken ? fetchGitHubEmails(accessToken) : Promise.resolve([]),
            ]);
            const rawProfile = (await userRes.json()) as GitHubProfile;
            const verifiedEmail = pickVerifiedGitHubEmail(githubEmails);
            return {
              ...rawProfile,
              email: verifiedEmail,
              githubEmails,
            };
          },
        },
        profile(profile) {
          return {
            id: String(profile.id),
            name: profile.name ?? profile.login,
            email: profile.email ?? null,
            image: profile.avatar_url ?? null,
          };
        },
      })
    );
  }

  if (isDevLoginEnabled()) {
    providers.push(
      Credentials({
        id: "dev-credentials",
        name: "Dev sign-in",
        credentials: {
          email: {
            label: "Email",
            type: "email",
            placeholder: "dev@overlap.local",
          },
        },
        async authorize(credentials) {
          if (!isDevLoginEnabled()) {
            return null;
          }

          const parsed = devEmailSchema.safeParse(credentials);
          if (!parsed.success) {
            return null;
          }

          const email = parsed.data.email;
          const adapter = getAuthAdapter();
          let user = adapter.getUserByEmail
            ? await adapter.getUserByEmail(email)
            : null;

          if (!user && adapter.createUser) {
            const fallbackName = email.split("@")[0] || "Dev User";
            user = await adapter.createUser({
              id: randomUUID(),
              email,
              name: fallbackName,
              emailVerified: new Date(),
              image: null,
            });
          }

          if (!user) return null;

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            image: user.image,
          };
        },
      })
    );
  }

  return providers;
}

export function buildAuthConfig(): NextAuthConfig {
  const adapter = getAuthAdapter();
  return {
    adapter,
    providers: buildProviders(),
    // JWT session cookies verify in Next 16 Node proxy without DB round trips
    // and support the dev Credentials provider, while OAuth users/accounts
    // persist via DrizzleAdapter (when DATABASE_URL is set) or FileAuthAdapter.
    session: {
      strategy: "jwt",
    },
    trustHost: resolveTrustHost(),
    pages: {
      signIn: "/sign-in",
      error: "/sign-in",
    },
    callbacks: {
      async signIn({ user, account, profile }) {
        if (!account || account.type !== "oauth") {
          return true;
        }

        if (account.provider === "google") {
          const decision = evaluateOAuthSignIn({
            provider: "google",
            email:
              user.email ??
              (typeof profile?.email === "string" ? profile.email : null),
            googleEmailVerified: profile?.email_verified,
          });
          if (!decision.allowed) {
            return decision.redirectUrl;
          }
          if (!user.email) {
            user.email = decision.email;
          }
          return true;
        }

        if (account.provider === "github") {
          const preloaded = Array.isArray(profile?.githubEmails)
            ? (profile.githubEmails as GitHubEmailRecord[])
            : null;
          const githubEmails =
            preloaded ??
            (account.access_token
              ? await fetchGitHubEmails(account.access_token)
              : []);
          const decision = evaluateOAuthSignIn({
            provider: "github",
            email:
              user.email ??
              (typeof profile?.email === "string" ? profile.email : null),
            githubEmails,
          });
          if (!decision.allowed) {
            return decision.redirectUrl;
          }
          if (!user.email) {
            user.email = decision.email;
          }
          return true;
        }

        return true;
      },
      redirect({ url, baseUrl }) {
        const safePath = sanitizeCallbackUrl(url, baseUrl);
        return new URL(safePath, baseUrl).toString();
      },
      jwt({ token, user }) {
        if (user?.id) {
          token.userId = user.id;
          token.sub = user.id;
        }
        return token;
      },
      session({ session, token }) {
        const userId =
          typeof token.userId === "string"
            ? token.userId
            : typeof token.sub === "string"
              ? token.sub
              : null;
        if (session.user && userId) {
          session.user.id = userId;
        }
        return session;
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(
  buildAuthConfig()
);
