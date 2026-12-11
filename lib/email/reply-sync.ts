import { resolveGoogleFetch } from "@/lib/integrations/fake-google";
import {
  type FetchLike,
  GMAIL_METADATA_SCOPE,
  getAccessToken,
  IntegrationError,
  markGoogleIntegrationRevoked,
} from "@/lib/integrations/google";
import { markDraftReplied } from "@/lib/outreach/board";
import { getStore, type OverlapStore } from "@/lib/store";

const GMAIL_THREAD_BASE_URL =
  "https://gmail.googleapis.com/gmail/v1/users/me/threads";

interface GmailMetadataHeader {
  name?: string;
  value?: string;
}

interface GmailThreadMessage {
  id?: string;
  internalDate?: string;
  payload?: {
    headers?: GmailMetadataHeader[];
  };
}

interface GmailThreadResponse {
  id?: string;
  messages?: GmailThreadMessage[];
}

export function extractEmailAddress(headerValue: string): string | null {
  const angleMatch = headerValue.match(/<([^<>\s]+@[^<>\s]+)>/);
  const candidate = angleMatch?.[1] ?? headerValue.trim();
  const bareMatch = candidate.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return bareMatch ? bareMatch[0].toLowerCase() : null;
}

function getHeaderValue(
  headers: GmailMetadataHeader[] | undefined,
  targetName: string
): string | null {
  if (!headers) return null;
  const lower = targetName.toLowerCase();
  const found = headers.find((h) => h.name?.toLowerCase() === lower);
  return found?.value?.trim() || null;
}

function resolveMessageTimestampMs(message: GmailThreadMessage): number | null {
  if (message.internalDate) {
    const parsed = Number.parseInt(message.internalDate, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  const dateHeader = getHeaderValue(message.payload?.headers, "Date");
  if (dateHeader) {
    const ms = Date.parse(dateHeader);
    if (!Number.isNaN(ms)) {
      return ms;
    }
  }
  return null;
}

export interface ReplySyncResult {
  ok: boolean;
  code?: "GMAIL_NOT_CONNECTED" | "reconnect_required" | "SYNC_FAILED";
  repliesFound: number;
  checked: number;
  deletedThreads: number;
  lastReplySyncAt: string | null;
}

/**
 * Checks Gmail thread metadata (`From`, `Date`) for sent emails and marks
 * drafts Replied when a message from another sender arrives after send.
 */
export async function syncGmailReplies({
  userId,
  userEmail,
  store = getStore(),
  fetchFn,
  nowMs = Date.now(),
  clientId,
  clientSecret,
  authSecret,
}: {
  userId: string;
  userEmail?: string | null;
  store?: OverlapStore;
  fetchFn?: FetchLike;
  nowMs?: number;
  clientId?: string;
  clientSecret?: string;
  authSecret?: string;
}): Promise<ReplySyncResult> {
  const resolvedFetch = resolveGoogleFetch(fetchFn);
  const integration = await store.getIntegration(userId, "google");
  const currentSettings = await store.getUserSettings(userId);

  let accessToken: string;
  try {
    accessToken = await getAccessToken(userId, GMAIL_METADATA_SCOPE, {
      store,
      fetchFn: resolvedFetch,
      clientId,
      clientSecret,
      authSecret,
      nowMs,
    });
  } catch (err) {
    if (err instanceof IntegrationError) {
      const code =
        err.code === "not_connected"
          ? "GMAIL_NOT_CONNECTED"
          : err.code === "reconnect_required" || err.code === "scope_missing"
            ? "reconnect_required"
            : "SYNC_FAILED";
      return {
        ok: false,
        code,
        repliesFound: 0,
        checked: 0,
        deletedThreads: 0,
        lastReplySyncAt: currentSettings.lastReplySyncAt,
      };
    }
    return {
      ok: false,
      code: "SYNC_FAILED",
      repliesFound: 0,
      checked: 0,
      deletedThreads: 0,
      lastReplySyncAt: currentSettings.lastReplySyncAt,
    };
  }

  const [sentEmails, drafts] = await Promise.all([
    store.listSentEmails(userId),
    store.listDrafts(userId),
  ]);
  const draftMap = new Map(drafts.map((d) => [d.id, d]));

  const ownAddresses = new Set<string>();
  if (integration?.googleEmail) {
    ownAddresses.add(integration.googleEmail.trim().toLowerCase());
  }
  if (userEmail) {
    ownAddresses.add(userEmail.trim().toLowerCase());
  }

  let checked = 0;
  let repliesFound = 0;
  let deletedThreads = 0;

  for (const sent of sentEmails) {
    if (sent.repliedAt || !sent.threadId) continue;
    const draft = draftMap.get(sent.draftId);
    if (!draft || draft.status === "replied") continue;

    checked += 1;
    const url = `${GMAIL_THREAD_BASE_URL}/${encodeURIComponent(
      sent.threadId
    )}?format=metadata&metadataHeaders=From&metadataHeaders=Date`;

    let res: Response;
    try {
      res = await resolvedFetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      continue;
    }

    if (res.status === 404) {
      deletedThreads += 1;
      continue;
    }

    if (res.status === 401) {
      await markGoogleIntegrationRevoked(userId, store, nowMs);
      return {
        ok: false,
        code: "reconnect_required",
        repliesFound,
        checked,
        deletedThreads,
        lastReplySyncAt: currentSettings.lastReplySyncAt,
      };
    }

    if (!res.ok) {
      continue;
    }

    let threadData: GmailThreadResponse = {};
    try {
      threadData = (await res.json()) as GmailThreadResponse;
    } catch {
      continue;
    }

    const sentAtMs = new Date(sent.sentAt).getTime();
    const senderOwn = new Set(ownAddresses);
    if (sent.fromEmail) {
      senderOwn.add(sent.fromEmail.trim().toLowerCase());
    }

    const replies = (threadData.messages ?? [])
      .map((msg) => {
        const fromRaw = getHeaderValue(msg.payload?.headers, "From");
        const fromEmail = fromRaw ? extractEmailAddress(fromRaw) : null;
        const msgTimeMs = resolveMessageTimestampMs(msg);
        return { fromEmail, msgTimeMs };
      })
      .filter(
        (item): item is { fromEmail: string; msgTimeMs: number } =>
          typeof item.fromEmail === "string" &&
          item.fromEmail.length > 0 &&
          item.msgTimeMs !== null
      )
      .filter(
        (item) =>
          !senderOwn.has(item.fromEmail) &&
          (Number.isNaN(sentAtMs) || item.msgTimeMs > sentAtMs)
      )
      .sort((a, b) => a.msgTimeMs - b.msgTimeMs);

    const earliestReply = replies[0];
    if (earliestReply) {
      const repliedAtIso = new Date(earliestReply.msgTimeMs).toISOString();
      await store.saveSentEmail(userId, {
        ...sent,
        repliedAt: repliedAtIso,
        replyFrom: earliestReply.fromEmail,
      });
      await markDraftReplied({
        store,
        userId,
        draftId: sent.draftId,
        note: `Reply detected from ${earliestReply.fromEmail}`,
        fetchFn: resolvedFetch,
        now: repliedAtIso,
      });
      repliesFound += 1;
    }
  }

  const lastReplySyncAt = new Date(nowMs).toISOString();
  await store.saveUserSettings(userId, { lastReplySyncAt });

  return {
    ok: true,
    repliesFound,
    checked,
    deletedThreads,
    lastReplySyncAt,
  };
}
