"use client";

import { Info, SignIn, WarningCircle } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { LegalLinks } from "@/components/legal-links";
import { LogoMark } from "@/components/logo-mark";
import { OAuthButtons } from "@/components/oauth-buttons";
import type { AuthCapabilities } from "@/lib/auth/capabilities";
import { getAuthErrorMessage } from "@/lib/auth/errors";

interface SignInCardProps {
  capabilities: AuthCapabilities;
  callbackUrl: string;
  initialError?: string;
}

export function SignInCard({
  capabilities,
  callbackUrl,
  initialError,
}: SignInCardProps) {
  const router = useRouter();
  const [devEmail, setDevEmail] = useState("");
  const [pendingDev, setPendingDev] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    getAuthErrorMessage(initialError)
  );

  const hasOAuth = capabilities.google || capabilities.github;

  async function handleDevSignIn(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const trimmed = devEmail.trim();
    if (!trimmed) {
      setErrorMessage("Enter an email address to sign in.");
      return;
    }

    setPendingDev(true);
    try {
      const result = await signIn("dev-credentials", {
        email: trimmed,
        redirect: false,
        callbackUrl,
      });

      if (!result || result.error) {
        setErrorMessage(
          getAuthErrorMessage(result?.error ?? "CredentialsSignin")
        );
        setPendingDev(false);
        return;
      }

      router.push(callbackUrl);
      router.refresh();
    } catch {
      setErrorMessage("Could not complete dev sign-in. Please try again.");
      setPendingDev(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md py-4 sm:py-8">
      <section className="clay-card space-y-6 p-7 sm:p-9">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2.5">
            <LogoMark size={36} />
            <span className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Overlap
            </span>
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
          <OAuthButtons
            callbackUrl={callbackUrl}
            showGoogle={capabilities.google}
            showGitHub={capabilities.github}
            disabled={pendingDev}
            layout="stack"
          />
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
                className="clay-inset clay-focus min-h-11 w-full px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={pendingDev}
              className="clay-btn-secondary clay-focus flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <SignIn size={16} weight="bold" aria-hidden="true" />
              <span>{pendingDev ? "Signing in..." : "Dev sign-in"}</span>
            </button>
          </form>
        ) : null}

        <footer className="border-t border-[var(--border-clay)] pt-4">
          <LegalLinks />
        </footer>
      </section>
    </div>
  );
}
