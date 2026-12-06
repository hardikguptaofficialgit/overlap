"use client";

import { GithubLogo, GoogleLogo, SpinnerGap } from "@phosphor-icons/react";
import { useEffect, useState, useTransition } from "react";
import { signInWithProviderAction } from "@/lib/auth/actions";

interface OAuthButtonsProps {
  callbackUrl?: string;
  showGoogle?: boolean;
  showGitHub?: boolean;
  disabled?: boolean;
  layout?: "row" | "stack";
}

type OAuthProvider = "google" | "github";

/** Shared Google and GitHub OAuth sign-in form buttons backed by Auth.js server actions. */
export function OAuthButtons({
  callbackUrl = "/matches",
  showGoogle = true,
  showGitHub = true,
  disabled = false,
  layout = "stack",
}: OAuthButtonsProps) {
  const [isPending, startTransition] = useTransition();
  const [pendingProvider, setPendingProvider] = useState<OAuthProvider | null>(
    null
  );

  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        setPendingProvider(null);
      }
    }
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const activePending = isPending ? pendingProvider : null;
  const anyDisabled = disabled || activePending !== null;

  function submitProvider(provider: OAuthProvider, formData: FormData) {
    setPendingProvider(provider);
    startTransition(async () => {
      try {
        await signInWithProviderAction(formData);
      } finally {
        setPendingProvider((current) => (current === provider ? null : current));
      }
    });
  }

  const containerClass =
    layout === "row"
      ? "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
      : "space-y-3";
  const formClass = layout === "row" ? "w-full sm:w-auto" : "w-full";
  const buttonWidthClass = layout === "row" ? "w-full sm:w-auto" : "w-full";

  const googlePending = activePending === "google";
  const githubPending = activePending === "github";

  return (
    <div className={containerClass}>
      <span className="sr-only" aria-live="polite">
        {activePending
          ? `Redirecting to ${activePending === "google" ? "Google" : "GitHub"}…`
          : ""}
      </span>

      {showGoogle ? (
        <form
          action={(formData) => submitProvider("google", formData)}
          className={formClass}
        >
          <input type="hidden" name="provider" value="google" />
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button
            type="submit"
            disabled={anyDisabled}
            aria-busy={googlePending}
            className={`clay-btn-primary clay-focus flex cursor-pointer items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${buttonWidthClass}`}
          >
            {googlePending ? (
              <SpinnerGap
                size={18}
                weight="bold"
                className="animate-spin"
                aria-hidden="true"
              />
            ) : (
              <GoogleLogo size={18} weight="bold" aria-hidden="true" />
            )}
            <span>
              {googlePending ? "redirecting…" : "continue with Google"}
            </span>
          </button>
        </form>
      ) : null}

      {showGitHub ? (
        <form
          action={(formData) => submitProvider("github", formData)}
          className={formClass}
        >
          <input type="hidden" name="provider" value="github" />
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button
            type="submit"
            disabled={anyDisabled}
            aria-busy={githubPending}
            className={`clay-btn-secondary clay-focus flex cursor-pointer items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${buttonWidthClass}`}
          >
            {githubPending ? (
              <SpinnerGap
                size={18}
                weight="bold"
                className="animate-spin"
                aria-hidden="true"
              />
            ) : (
              <GithubLogo size={18} weight="bold" aria-hidden="true" />
            )}
            <span>
              {githubPending ? "redirecting…" : "continue with GitHub"}
            </span>
          </button>
        </form>
      ) : null}
    </div>
  );
}
