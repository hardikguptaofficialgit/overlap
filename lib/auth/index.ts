import { randomUUID } from "node:crypto";
import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { z } from "zod";
import { getAuthAdapter } from "./adapter";
import {
  isDevLoginEnabled,
  isGitHubConfigured,
  isGoogleConfigured,
} from "./capabilities";

const devEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
});

function buildProviders(): NextAuthConfig["providers"] {
  const providers: NextAuthConfig["providers"] = [];

  if (isGoogleConfigured()) {
    providers.push(
      Google({
        clientId: process.env.AUTH_GOOGLE_ID!.trim(),
        clientSecret: process.env.AUTH_GOOGLE_SECRET!.trim(),
      })
    );
  }

  if (isGitHubConfigured()) {
    providers.push(
      GitHub({
        clientId: process.env.AUTH_GITHUB_ID!.trim(),
        clientSecret: process.env.AUTH_GITHUB_SECRET!.trim(),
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
    // JWT session cookies work with Next 16 proxy and the dev Credentials provider,
    // while OAuth users and accounts are still persisted via the Auth.js adapter.
    session: {
      strategy: "jwt",
    },
    trustHost: true,
    pages: {
      signIn: "/sign-in",
    },
    callbacks: {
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
