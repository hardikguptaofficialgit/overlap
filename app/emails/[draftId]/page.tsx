import {
  ArrowLeft,
  ArrowUpRight,
  MapPin,
  UserCircle,
} from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DraftEditor } from "@/components/draft-editor";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { OverlapChip } from "@/components/ui/overlap-chip";
import { requireUser } from "@/lib/auth/session";
import { buildAllowedFacts } from "@/lib/draft/facts";
import {
  countSentTodayKolkata,
  getGmailDailyCap,
} from "@/lib/email/send-policy";
import { isResendConfigured } from "@/lib/email/send-test";
import {
  GMAIL_SEND_SCOPE,
  isGoogleIntegrationConfigured,
} from "@/lib/integrations/google";
import { matchPerson } from "@/lib/match";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Draft editor",
  description: "Edit and fact-check a cold email draft.",
};

async function DraftDetailContent({
  params,
}: {
  params: Promise<{ draftId: string }>;
}) {
  await connection();
  const { draftId } = await params;
  const user = await requireUser(`/emails/${draftId}`);

  const validId = routeIdSchema.safeParse(draftId);
  if (!validId.success) {
    notFound();
  }

  const store = getStore();
  const draft = await store.getDraft(user.id, validId.data);
  if (!draft) {
    notFound();
  }

  const [
    personRecord,
    profile,
    allFacts,
    integration,
    userSettings,
    sentEmails,
    dncEntries,
  ] = await Promise.all([
    store.getPerson(draft.personId),
    store.getProfile(user.id),
    store.listFacts(user.id),
    store.getIntegration(user.id, "google"),
    store.getUserSettings(user.id),
    store.listSentEmails(user.id),
    store.listDoNotContact(user.id),
  ]);

  if (!personRecord || personRecord.company.id !== draft.companyId) {
    notFound();
  }

  const gmailConnected = Boolean(
    integration &&
      integration.status === "connected" &&
      integration.grantedScopes.includes(GMAIL_SEND_SCOPE) &&
      integration.googleEmail
  );
  const dailyCap = getGmailDailyCap();
  const sentTodayCount = countSentTodayKolkata(sentEmails);

  const { person, company } = personRecord;
  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );
  const matchResult = matchPerson(
    {
      facts: profileFacts,
      targetSectors: profile?.targetSectors ?? [],
    },
    personRecord
  );
  const allowedFacts = buildAllowedFacts({
    profile,
    facts: profileFacts,
    person,
    company,
    sessionUserName: user.name,
  });

  return (
    <div className="space-y-6">
      <section className="clay-card space-y-4 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="clay-chip-lilac inline-flex h-11 w-11 shrink-0 items-center justify-center">
              <UserCircle size={24} weight="duotone" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight">
                {person.name}
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                {person.role} @{" "}
                <Link
                  href={`/companies/${company.id}`}
                  className="clay-focus inline-flex min-h-10 items-center font-medium text-[var(--text-primary)] hover:underline sm:min-h-0"
                >
                  {company.name}
                </Link>
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="clay-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[var(--text-secondary)]">
                  <MapPin size={12} aria-hidden="true" />
                  <span>{person.location}</span>
                </span>
              </div>
            </div>
          </div>

          <Link
            href={`/people/${person.id}`}
            className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
          >
            <span>Founder profile</span>
            <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
          </Link>
        </div>

        {matchResult.chips.length > 0 ? (
          <div className="space-y-2 border-t border-[var(--border-clay)] pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Overlap context
            </p>
            <div className="flex flex-wrap gap-2">
              {matchResult.chips.map((reason, idx) => (
                <OverlapChip
                  key={`${reason.kind}-${reason.personFact}-${idx}`}
                  reason={reason}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="border-t border-[var(--border-clay)] pt-4 text-xs text-[var(--text-muted)]">
            No overlap chips for this founder yet — keep your note honest and
            specific to {company.name}.
          </p>
        )}
      </section>

      <DraftEditor
        initialDraft={draft}
        personId={person.id}
        allowedFacts={allowedFacts}
        recipientEmail={draft.toEmail ?? person.email ?? null}
        sessionEmail={user.email}
        emailConfigured={isResendConfigured()}
        defaultTone={profile?.preferences?.preferredTone ?? "short"}
        initialGmailStatus={{
          connected: gmailConnected,
          revoked: integration?.status === "revoked",
          googleEmail: integration?.googleEmail ?? null,
          googleConfigured: isGoogleIntegrationConfigured(),
          openTracking: userSettings.openTracking,
          dailyCap,
          sentTodayCount,
        }}
        initialDncEntries={dncEntries}
        initialSnippets={profile?.snippets ?? []}
      />
    </div>
  );
}

export default function DraftDetailPage({
  params,
}: {
  params: Promise<{ draftId: string }>;
}) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/emails"
          className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
        >
          <ArrowLeft size={14} weight="bold" aria-hidden="true" />
          <span>Back to Drafts</span>
        </Link>
        <Link
          href="/matches"
          className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
        >
          <span>Matches</span>
        </Link>
      </div>

      <Suspense
        fallback={<ClayRouteSkeleton rows={3} label="Loading draft..." />}
      >
        <DraftDetailContent params={params} />
      </Suspense>
    </div>
  );
}
