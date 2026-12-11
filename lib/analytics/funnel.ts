import {
  countSentTodayKolkata,
  getGmailDailyCap,
  getKolkataDayWindow,
} from "@/lib/email/send-policy";
import type {
  Company,
  Draft,
  DraftTone,
  EmailOpenRecord,
  Match,
  OutreachEvent,
  SentEmailRecord,
} from "@/lib/types";

export type FunnelStageId =
  | "matched"
  | "drafted"
  | "sent"
  | "opened"
  | "replied"
  | "meeting";

export interface FunnelStage {
  id: FunnelStageId;
  label: string;
  count: number;
  conversionFromPrev: number | null;
}

export interface ReplyRateBreakdownItem {
  key: string;
  label: string;
  sentCount: number;
  repliedCount: number;
  replyRate: number;
  lowSample: boolean;
}

export interface SendCapStatus {
  sentToday: number;
  dailyCap: number;
  remainingToday: number;
  percentUsed: number;
  resetAt: string;
}

export interface OutreachFunnelAnalytics {
  stages: FunnelStage[];
  sendCap: SendCapStatus;
  toneStats: ReplyRateBreakdownItem[];
  bestTone: ReplyRateBreakdownItem | null;
  sectorStats: ReplyRateBreakdownItem[];
  bestSector: ReplyRateBreakdownItem | null;
  totalSent: number;
  totalReplied: number;
}

const TONE_LABELS: Record<DraftTone, string> = {
  short: "Short",
  warm: "Warm",
  bold: "Bold",
};

function computeConversion(current: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round((current / prev) * 100);
}

function isDraftSent(
  draft: Draft,
  sentEmailByDraft: Map<string, SentEmailRecord>
): boolean {
  if (draft.status === "sent" || draft.status === "replied") return true;
  if (draft.sentAt) return true;
  if (draft.status !== "draft" && sentEmailByDraft.has(draft.id)) return true;
  return false;
}

function isDraftReplied(
  draft: Draft,
  sentEmailByDraft: Map<string, SentEmailRecord>
): boolean {
  if (draft.status === "replied" || Boolean(draft.repliedAt)) return true;
  if (draft.status === "draft") return false;
  return Boolean(sentEmailByDraft.get(draft.id)?.repliedAt);
}

function buildBreakdown(
  counts: Map<string, { label: string; sentCount: number; repliedCount: number }>
): ReplyRateBreakdownItem[] {
  const items: ReplyRateBreakdownItem[] = [];
  for (const [key, entry] of counts.entries()) {
    if (entry.sentCount <= 0) continue;
    const replyRate = Math.round((entry.repliedCount / entry.sentCount) * 100);
    items.push({
      key,
      label: entry.label,
      sentCount: entry.sentCount,
      repliedCount: entry.repliedCount,
      replyRate,
      lowSample: entry.sentCount < 3,
    });
  }

  items.sort((a, b) => {
    if (b.replyRate !== a.replyRate) return b.replyRate - a.replyRate;
    if (b.repliedCount !== a.repliedCount) return b.repliedCount - a.repliedCount;
    if (b.sentCount !== a.sentCount) return b.sentCount - a.sentCount;
    return a.label.localeCompare(b.label);
  });

  return items;
}

/**
 * Computes the user's outreach funnel, daily Gmail send cap meter,
 * and reply-rate rankings by tone and sector.
 */
export function computeOutreachFunnel({
  matches,
  drafts,
  events,
  sentEmails = [],
  emailOpens = [],
  companiesById = new Map<string, Company>(),
  dailyCap,
  nowMs = Date.now(),
}: {
  matches: ReadonlyArray<Match>;
  drafts: ReadonlyArray<Draft>;
  events: ReadonlyArray<OutreachEvent>;
  sentEmails?: ReadonlyArray<SentEmailRecord>;
  emailOpens?: ReadonlyArray<EmailOpenRecord>;
  companiesById?: Map<string, Company>;
  dailyCap?: number;
  nowMs?: number;
}): OutreachFunnelAnalytics {
  const matchedCount = new Set(matches.map((m) => m.personId)).size;

  const draftById = new Map(drafts.map((d) => [d.id, d]));
  const sentEmailByDraft = new Map(sentEmails.map((s) => [s.draftId, s]));
  const openDraftIds = new Set(emailOpens.map((o) => o.draftId));

  const eventsByDraft = new Map<string, OutreachEvent[]>();
  for (const ev of events) {
    if (!ev.draftId) continue;
    const list = eventsByDraft.get(ev.draftId) ?? [];
    list.push(ev);
    eventsByDraft.set(ev.draftId, list);
  }

  // Group follow-up drafts under their root outreach draft so one thread counts once.
  const familyByRootId = new Map<string, Draft[]>();
  for (const draft of drafts) {
    let root = draft;
    const seen = new Set<string>([draft.id]);
    while (root.followUpOfDraftId) {
      const parent = draftById.get(root.followUpOfDraftId);
      if (!parent || seen.has(parent.id)) break;
      seen.add(parent.id);
      root = parent;
    }
    const list = familyByRootId.get(root.id) ?? [];
    list.push(draft);
    familyByRootId.set(root.id, list);
  }

  let draftedCount = 0;
  let sentCount = 0;
  let openedCount = 0;
  let repliedCount = 0;
  let meetingCount = 0;

  for (const family of familyByRootId.values()) {
    draftedCount += 1;

    const familySent = family.some((d) => isDraftSent(d, sentEmailByDraft));
    if (familySent) {
      sentCount += 1;
    }

    const familyOpened =
      familySent && family.some((d) => openDraftIds.has(d.id));
    if (familyOpened) {
      openedCount += 1;
    }

    const familyReplied =
      familySent && family.some((d) => isDraftReplied(d, sentEmailByDraft));
    if (familyReplied) {
      repliedCount += 1;
    }

    const hasMeeting = family.some((d) => {
      if (d.status === "draft") return false;
      const evs = eventsByDraft.get(d.id) ?? [];
      const latestMeeting = evs
        .filter((e) => e.status === "meeting_booked")
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
        .pop();
      if (!latestMeeting) return false;
      if (!d.repliedAt) return true;
      return latestMeeting.occurredAt >= d.repliedAt;
    });

    if (hasMeeting) {
      meetingCount += 1;
    }
  }

  const rawStages: Array<{ id: FunnelStageId; label: string; count: number }> =
    [
      { id: "matched", label: "Matched", count: matchedCount },
      { id: "drafted", label: "Drafted", count: draftedCount },
      { id: "sent", label: "Sent", count: sentCount },
      { id: "opened", label: "Opened", count: openedCount },
      { id: "replied", label: "Replied", count: repliedCount },
      { id: "meeting", label: "Meeting", count: meetingCount },
    ];

  const stages: FunnelStage[] = rawStages.map((stage, idx) => ({
    ...stage,
    conversionFromPrev:
      idx === 0 ? null : computeConversion(stage.count, rawStages[idx - 1]!.count),
  }));

  const resolvedCap = dailyCap ?? getGmailDailyCap();
  const sentToday = countSentTodayKolkata(sentEmails, nowMs);
  const { resetAt } = getKolkataDayWindow(nowMs);
  const sendCap: SendCapStatus = {
    sentToday,
    dailyCap: resolvedCap,
    remainingToday: Math.max(0, resolvedCap - sentToday),
    percentUsed:
      resolvedCap > 0
        ? Math.min(100, Math.round((sentToday / resolvedCap) * 100))
        : 0,
    resetAt,
  };

  const toneMap = new Map<
    string,
    { label: string; sentCount: number; repliedCount: number }
  >();
  const sectorMap = new Map<
    string,
    { label: string; sentCount: number; repliedCount: number }
  >();

  let totalSent = 0;
  let totalReplied = 0;

  for (const draft of drafts) {
    if (!isDraftSent(draft, sentEmailByDraft)) continue;
    totalSent += 1;
    const replied = isDraftReplied(draft, sentEmailByDraft);
    if (replied) totalReplied += 1;

    if (draft.tone && TONE_LABELS[draft.tone]) {
      const current = toneMap.get(draft.tone) ?? {
        label: TONE_LABELS[draft.tone],
        sentCount: 0,
        repliedCount: 0,
      };
      current.sentCount += 1;
      if (replied) current.repliedCount += 1;
      toneMap.set(draft.tone, current);
    }

    const sector = companiesById.get(draft.companyId)?.sector?.trim();
    if (sector) {
      const key = sector.toLowerCase();
      const current = sectorMap.get(key) ?? {
        label: sector,
        sentCount: 0,
        repliedCount: 0,
      };
      current.sentCount += 1;
      if (replied) current.repliedCount += 1;
      sectorMap.set(key, current);
    }
  }

  const toneStats = buildBreakdown(toneMap);
  const sectorStats = buildBreakdown(sectorMap);

  return {
    stages,
    sendCap,
    toneStats,
    bestTone: toneStats[0] ?? null,
    sectorStats,
    bestSector: sectorStats[0] ?? null,
    totalSent,
    totalReplied,
  };
}
