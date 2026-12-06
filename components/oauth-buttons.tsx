import { GithubLogo, GoogleLogo } from "@phosphor-icons/react/ssr";
import { signInWithProviderAction } from "@/lib/auth/actions";

interface OAuthButtonsProps {
  callbackUrl?: string;
  showGoogle?: boolean;
  showGitHub?: boolean;
  disabled?: boolean;
  layout?: "row" | "stack";
}

/** Shared Google and GitHub OAuth sign-in form buttons backed by Auth.js server actions. */
export function OAuthButtons({
  callbackUrl = "/matches",
  showGoogle = true,
  showGitHub = true,
  disabled = false,
  layout = "stack",
}: OAuthButtonsProps) {
  const containerClass =
    layout === "row"
      ? "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
      : "space-y-3";
  const formClass = layout === "row" ? "w-full sm:w-auto" : "w-full";
  const buttonWidthClass = layout === "row" ? "w-full sm:w-auto" : "w-full";

  return (
    <div className={containerClass}>
      {showGoogle ? (
        <form action={signInWithProviderAction} className={formClass}>
          <input type="hidden" name="provider" value="google" />
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button
            type="submit"
            disabled={disabled}
            className={`clay-btn-primary clay-focus flex cursor-pointer items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${buttonWidthClass}`}
          >
            <GoogleLogo size={18} weight="bold" aria-hidden="true" />
            <span>continue with Google</span>
          </button>
        </form>
      ) : null}

      {showGitHub ? (
        <form action={signInWithProviderAction} className={formClass}>
          <input type="hidden" name="provider" value="github" />
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button
            type="submit"
            disabled={disabled}
            className={`clay-btn-secondary clay-focus flex cursor-pointer items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${buttonWidthClass}`}
          >
            <GithubLogo size={18} weight="bold" aria-hidden="true" />
            <span>continue with GitHub</span>
          </button>
        </form>
      ) : null}
    </div>
  );
}
