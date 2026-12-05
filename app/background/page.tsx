import { NotePencil } from "@phosphor-icons/react/ssr";
import { connection } from "next/server";
import { Suspense } from "react";
import { BackgroundWorkbench } from "@/components/background-workbench";
import { requireUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";

async function BackgroundLoader() {
  await connection();
  const user = await requireUser("/background");
  const store = getStore();
  const [sectors, profile, allFacts] = await Promise.all([
    store.listSectors(),
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);

  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );

  return (
    <BackgroundWorkbench
      sectors={sectors}
      initialProfile={profile}
      initialFacts={profileFacts}
      defaultName={user.name ?? ""}
      defaultEmail={user.email ?? ""}
    />
  );
}

export default function BackgroundPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <span className="clay-chip-sage inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <NotePencil size={14} weight="bold" aria-hidden="true" />
          <span>Step 1</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">
          Add your background
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Share your CV and a few quick notes so Overlap can pull out grounded
          education, company, skill, and interest facts for founder outreach.
        </p>
      </header>

      <Suspense
        fallback={
          <div className="clay-card p-8 text-sm text-[var(--text-secondary)]">
            Loading your background workspace...
          </div>
        }
      >
        <BackgroundLoader />
      </Suspense>
    </div>
  );
}
