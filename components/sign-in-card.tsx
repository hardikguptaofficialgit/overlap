"use client";

import {
  GithubLogo,
  GoogleLogo,
  Info,
  Intersect,
  SignIn,
  WarningCircle,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState } from "react";
import type { AuthCapabilities } from "@/lib/auth/capabilities";

interface SignInCardProps {
  capabilities: AuthCapabilities;
  callbackUrl: string;
  initialError?: string;
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  CredentialsSignin: "Please enter a valid email address to sign in.",
  OAuthAccountNotLinked:
    "That email is already linked to another sign-in provider.",
  AccessDenied: "Sign-in was denied. Please try again.",
  Configuration: "Authentication is not configured on this server.",
};

export function SignInCard({
  capabilities,
  callbackUrl,
  initialError,
}: SignInCardProps) {
  const router = useRouter();
  const [devEmail, setDevEmail] = useState("");
  const [pendingProvider, setPendingProvider] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialError
      ? (AUTH_ERROR_MESSAGES[initialError] ??
          "Could not complete sign-in. Please try again.")
      : null
  );

  const hasOAuth = capabilities.google || capabilities.github;

  async function handleOAuthSignIn(provider: "google" | "github") {
    setErrorMessage(null);
    setPendingProvider(provider);
    try {
      await signIn(provider, { callbackUrl });
    } catch {
      setErrorMessage("Could not start sign-in. Please try again.");
      setPendingProvider(null);
    }
  }

  async function handleDevSignIn(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const trimmed = devEmail.trim();
    if (!trimmed) {
      setErrorMessage("Enter an email address to sign in.");
      return;
    }

    setPendingProvider("dev-credentials");
    try {
      const result = await signIn("dev-credentials", {
        email: trimmed,
        redirect: false,
        callbackUrl,
      });

      if (!result || result.error) {
        setErrorMessage(
          AUTH_ERROR_MESSAGES[result?.error ?? ""] ??
            "Could not sign in with that email."
        );
        setPendingProvider(null);
        return;
      }

      router.push(callbackUrl);
      router.refresh();
    } catch {
      setErrorMessage("Could not complete dev sign-in. Please try again.");
      setPendingProvider(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md py-4 sm:py-8">
      <section className="clay-card space-y-6 p-7 sm:p-9">
        <div className="space-y-3">
          <div className="clay-chip-sage inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold">
            <Intersect size={15} weight="bold" aria-hidden="true" />
            <span>Overlap</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Sign in to Overlap
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Keep your CV facts, founder browsing, and cold-outreach notes scoped
            to your own account.
          </p>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            aria-live="polite"
            className="clay-card-soft flex items-start gap-3 px-4 py-3 text-sm"
          >
            <WarningCircle
              size={18}
              weight="bold"
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <p className="text-[var(--text-primary)]">{errorMessage}</p>
          </div>
        ) : null}

        {hasOAuth ? (
          <div className="space-y-3">
            {capabilities.google ? (
              <button
                type="button"
                disabled={pendingProvider !== null}
                onClick={() => void handleOAuthSignIn("google")}
                className="clay-btn-primary clay-focus flex w-full cursor-pointer items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <GoogleLogo size={18} weight="bold" aria-hidden="true" />
                <span>
                  {pendingProvider === "google"
                    ? "Continuing with Google..."
                    : "Continue with Google"}
                </span>
              </button>
            ) : null}

            {capabilities.github ? (
              <button
                type="button"
                disabled={pendingProvider !== null}
                onClick={() => void handleOAuthSignIn("github")}
                className="clay-btn-secondary clay-focus flex w-full cursor-pointer items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <GithubLogo size={18} weight="bold" aria-hidden="true" />
                <span>
                  {pendingProvider === "github"
                    ? "Continuing with GitHub..."
                    : "Continue with GitHub"}
                </span>
              </button>
            ) : null}
          </div>
        ) : (
          <div
            role="status"
            aria-live="polite"
            className="clay-inset flex items-start gap-3 px-4 py-3.5 text-sm text-[var(--text-secondary)]"
          >
            <Info
              size={18}
              weight="duotone"
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[var(--text-primary)]"
            />
            <p>No sign-in provider configured, see README</p>
          </div>
        )}

        {capabilities.devLogin ? (
          <form
            onSubmit={(e) => void handleDevSignIn(e)}
            className="clay-card-soft space-y-3 p-4"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Local development only
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="dev-signin-email"
                className="block text-sm font-semibold"
              >
                Email
              </label>
              <input
                id="dev-signin-email"
                name="email"
                type="email"
                required
                value={devEmail}
                onChange={(e) => setDevEmail(e.target.value)}
                placeholder="you@example.com"
                className="clay-inset clay-focus w-full px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>
            <button
              type="submit"
              disabled={pendingProvider !== null}
              className="clay-btn-secondary clay-focus flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <SignIn size={16} weight="bold" aria-hidden="true" />
              <span>
                {pendingProvider === "dev-credentials"
                  ? "Signing in..."
                  : "Dev sign-in"}
              </span>
            </button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
