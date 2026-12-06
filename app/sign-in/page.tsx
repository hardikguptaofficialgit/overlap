import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SignInCard } from "@/components/sign-in-card";
import { sanitizeCallbackUrl } from "@/lib/auth/callback";
import { getAuthCapabilities } from "@/lib/auth/capabilities";
import {
  getCurrentUser,
  resolveSignedInRedirectPath,
} from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Overlap.",
};

type RawSearchParams = Record<string, string | string[] | undefined>;

function readParam(params: RawSearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

async function SignInLoader({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await connection();
  await cookies();
  const resolved = await searchParams;
  const rawCallback = readParam(resolved, "callbackUrl");
  const callbackUrl = sanitizeCallbackUrl(rawCallback);

  const user = await getCurrentUser();
  if (user) {
    const destination = await resolveSignedInRedirectPath(user.id, rawCallback);
    redirect(destination);
  }

  const initialError = readParam(resolved, "error");
  const capabilities = getAuthCapabilities();

  return (
    <SignInCard
      capabilities={capabilities}
      callbackUrl={callbackUrl}
      initialError={initialError}
    />
  );
}

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-md py-4 sm:py-8">
          <div className="clay-card space-y-4 p-7 sm:p-9">
            <div className="h-6 w-24 rounded-full bg-[var(--bg-surface-soft)]" />
            <div className="h-8 w-48 rounded-2xl bg-[var(--bg-surface-soft)]" />
            <div className="h-12 w-full rounded-full bg-[var(--bg-surface-soft)]" />
          </div>
        </div>
      }
    >
      <SignInLoader searchParams={searchParams} />
    </Suspense>
  );
}
