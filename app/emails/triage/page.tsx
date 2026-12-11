import { ArrowLeft } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DraftTriage, type TriageDraftItem } from "@/components/draft-triage";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import { factCheckDraft } from "@/lib/draft/factcheck";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { parseTriageIds } from "@/lib/draft/triage";
import {
  countSentTodayKolkata,
  getGmailDailyCap,
} from "@/lib/email/send-policy";
import { isResendConfigured } from "@/lib/email/send-test";
import { GMAIL_SEND_SCOPE } from "@/lib/integrations/google";
import { filterActiveDrafts } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";
import { routeIdSchema } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Triage drafts",
  description: "Review, edit, copy, and send drafted emails one by one.",
};

type RawSearchParams = Record<string, string | string[] | undefined>;

async function DraftTriageContent({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await connection();
  const user = await requireUser("/emails/triage");
  const resolved = await searchParams;

  const requestedIds = parseTriageIds(
    resolved.ids,
    (id) => routeIdSchema.safeParse(id).success
  );
  const rawSkipped = Array.isArray(resolved.skipped)
    ? resolved.skipped[0]
    : resolved.skipped;
  const skippedCount = Number.parseInt(rawSkipped ?? "0", 10) || 0;

  const store = getStore();
  const [
    allDrafts,
    people,
    profile,
    allFacts,
    integration,
    sentEmails,
    dncEntries,
  ] = await Promise.all([
    store.listDrafts(user.id),
    store.listPeople(),
    store.getProfile(user.id),
    store.listFacts(user.id),
    store.getIntegration(user.id, "google"),
    store.listSentEmails(user.id),
    store.listDoNotContact(user.id),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const draftsById = new Map(allDrafts.map((draft) => [draft.id, draft]));
  const profileFacts = allFacts.filter(
    (fact) => fact.personId === null && fact.companyId === null
  );

  const selectedDrafts =
    requestedIds.length > 0
      ? requestedIds
          .map((id) => draftsById.get(id))
          .filter((d): d is NonNullable<typeof d> => Boolean(d))
      : filterActiveDrafts(allDrafts, peopleMap)
          .filter((d) => d.status === "draft" || d.status === "approved")
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const items: TriageDraftItem[] = [];
  for (const draft of selectedDrafts) {
    const personRecord = peopleMap.get(draft.personId);
    if (!personRecord || personRecord.company.id !== draft.companyId) {
      continue;
    }
    const allowedFacts = buildAllowedFacts({
      profile,
      facts: profileFacts,
      person: personRecord.person,
      company: personRecord.company,
      sessionUserName: user.name,
    });
    const check = factCheckDraft({
      body: draft.body,
      allowedFacts,
      generatedSentences: draft.generatedSentences,
    });
    items.push({
      draft,
      person: personRecord.person,
      company: personRecord.company,
      factCheck: {
        allBacked: check.allBacked,
        unsupportedCount: check.unsupportedCount,
        pillLabel: check.pillLabel,
      },
    });
  }

  const gmailConnected = Boolean(
    integration &&
      integration.status === "connected" &&
      integration.grantedScopes.includes(GMAIL_SEND_SCOPE) &&
      integration.googleEmail
  );

  return (
    <DraftTriage
      initialItems={items}
      initialGmailStatus={{
        connected: gmailConnected,
        revoked: integration?.status === "revoked",
        googleEmail: integration?.googleEmail ?? null,
        dailyCap: getGmailDailyCap(),
        sentTodayCount: countSentTodayKolkata(sentEmails),
      }}
      dncEntries={dncEntries}
      sessionEmail={user.email}
      emailConfigured={isResendConfigured()}
      skippedCount={skippedCount}
    />
  );
}

export default function DraftTriagePage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            Triage drafts
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Review, copy, edit, or send drafted emails one at a time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/matches"
            className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
          >
            <ArrowLeft size={14} weight="bold" aria-hidden="true" />
            <span>Matches</span>
          </Link>
          <Link
            href="/emails"
            className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
          >
            <span>All drafts</span>
          </Link>
        </div>
      </div>

      <Suspense
        fallback={<ClayRouteSkeleton rows={3} label="Loading triage queue..." />}
      >
        <DraftTriageContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
