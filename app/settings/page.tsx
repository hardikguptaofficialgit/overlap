import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { SettingsClient } from "@/components/settings-client";
import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";
import { requireUser } from "@/lib/auth/session";
import {
  countSentTodayKolkata,
  getGmailDailyCap,
  getKolkataDayWindow,
} from "@/lib/email/send-policy";
import {
  isGoogleIntegrationConfigured,
  sanitizeIntegrationForClient,
} from "@/lib/integrations/google";
import { listEnrichedPendingSends } from "@/lib/mcp/agent-requests";
import { sanitizeApiToken } from "@/lib/mcp/tokens";
import { getUserSnippets } from "@/lib/snippets-store";
import { getStore } from "@/lib/store";

export const metadata: Metadata = {
  title: "Settings",
  description:
    "Manage Gmail and Google Calendar connections, daily sending limits, open tracking, and do-not-contact rules.",
};

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied:
    "Google permission prompt was cancelled. No changes were saved.",
  scope_missing:
    "All requested Google permissions are required. Please try connecting again.",
  invalid_state:
    "Your OAuth session check expired or did not match. Please try connecting again.",
  token_exchange_failed:
    "Could not exchange the Google authorization code. Please try again.",
  email_unverified:
    "Your Google account email is not verified. Use a verified Google account.",
  not_configured:
    "Google OAuth credentials are not configured on this server.",
  invalid_feature: "Unsupported integration feature requested.",
  oauth_error: "Google returned an error while connecting. Please try again.",
};

async function SettingsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const user = await requireUser("/settings");
  const params = await searchParams;
  const store = getStore();

  const [
    settings,
    integration,
    sentEmails,
    dncEntries,
    apiTokens,
    pendingSends,
    snippets,
  ] = await Promise.all([
    store.getUserSettings(user.id),
    store.getIntegration(user.id, "google"),
    store.listSentEmails(user.id),
    store.listDoNotContact(user.id),
    store.listApiTokens(user.id),
    listEnrichedPendingSends(user.id, store),
    getUserSnippets(user.id, store),
  ]);

  const sanitizedTokens = apiTokens.map((token) => sanitizeApiToken(token));

  const dailyCap = getGmailDailyCap();
  const sentTodayCount = countSentTodayKolkata(sentEmails);
  const { resetAt } = getKolkataDayWindow();

  const connectedParam = Array.isArray(params.connected)
    ? params.connected[0]
    : params.connected;
  const errorParam = Array.isArray(params.error)
    ? params.error[0]
    : params.error;
  const mismatchParam = Array.isArray(params.email_mismatch)
    ? params.email_mismatch[0]
    : params.email_mismatch;

  let oauthBanner: {
    type: "success" | "warning" | "error";
    message: string;
  } | null = null;

  if (errorParam) {
    oauthBanner = {
      type: "error",
      message:
        OAUTH_ERROR_MESSAGES[errorParam] ??
        "Could not connect Gmail. Please try again.",
    };
  } else if (connectedParam === "gmail") {
    oauthBanner =
      mismatchParam === "1"
        ? {
            type: "warning",
            message:
              "Gmail connected with a different email address than your Overlap sign-in account.",
          }
        : {
            type: "success",
            message: "Gmail connected and ready to send.",
          };
  } else if (connectedParam === "calendar") {
    oauthBanner =
      mismatchParam === "1"
        ? {
            type: "warning",
            message:
              "Google Calendar connected with a different email address than your Overlap sign-in account.",
          }
        : {
            type: "success",
            message: "Google Calendar connected and ready for follow-up events.",
          };
  }

  return (
    <SettingsClient
      userEmail={user.email}
      initialSettings={settings}
      initialIntegration={sanitizeIntegrationForClient(integration)}
      googleConfigured={isGoogleIntegrationConfigured()}
      gmailDailyCap={dailyCap}
      sentTodayCount={sentTodayCount}
      resetAt={resetAt}
      initialDncEntries={dncEntries}
      initialApiTokens={sanitizedTokens}
      initialPendingSends={pendingSends}
      initialSnippets={snippets}
      oauthBanner={oauthBanner}
    />
  );
}

export default function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Connect Gmail and Google Calendar, review daily sending limits, and
          manage do-not-contact rules.
        </p>
      </header>

      <Suspense
        fallback={<ClayRouteSkeleton rows={3} label="Loading settings..." />}
      >
        <SettingsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
