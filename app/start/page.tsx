import { Intersect } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { OnboardingWizard } from "@/components/onboarding-wizard";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { isProfileCompleted } from "@/lib/profile/completion";
import { getStore } from "@/lib/store";

export const metadata: Metadata = {
  title: "Start",
  description: "Add your CV and background to find founder overlap.",
};

async function StartContent() {
  await connection();
  const user = await requireUser("/start");
  const store = getStore();
  const [existingProfile, sectors] = await Promise.all([
    store.getProfile(user.id),
    store.listSectors(),
  ]);

  if (isProfileCompleted(existingProfile)) {
    redirect("/matches");
  }

  return (
    <OnboardingWizard
      sectors={sectors}
      defaultName={user.name ?? ""}
      defaultEmail={user.email ?? ""}
    />
  );
}

export default function StartPage() {
  return (
    <div className="space-y-6">
      <header className="mx-auto max-w-2xl space-y-2 text-center">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold lowercase">
          <Intersect size={14} weight="bold" aria-hidden="true" />
          <span>get started</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight lowercase">
          find your founder overlap
        </h1>
        <p className="text-sm text-[var(--text-secondary)] sm:text-base lowercase">
          three quick steps to match your background with indian startup
          founders.
        </p>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={3} label="Loading onboarding..." />}
      >
        <StartContent />
      </Suspense>
    </div>
  );
}
