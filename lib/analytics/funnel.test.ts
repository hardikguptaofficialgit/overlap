import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  Company,
  Draft,
  EmailOpenRecord,
  Match,
  OutreachEvent,
  SentEmailRecord,
} from "@/lib/types";
import { computeOutreachFunnel } from "./funnel";

function makeMatch(id: string, personId: string, companyId: string): Match {
  return {
    id,
    userId: "u1",
    personId,
    companyId,
    score: 80,
    reasons: [],
    sharedPoints: [],
    computedAt: "2026-12-01T00:00:00.000Z",
  };
}

function makeDraft(overrides: Partial<Draft> & { id: string }): Draft {
  return {
    userId: "u1",
    personId: "p1",
    companyId: "c1",
    subject: "Hello",
    body: "Body",
    status: "draft",
    tone: "short",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeCompany(id: string, sector: string): Company {
  return {
    id,
    name: id,
    website: "https://example.com",
    city: "Bengaluru",
    sector,
    stage: "Seed",
    foundedYear: 2022,
    oneLiner: "Startup",
    whyWanted: "Growth",
    source: "curated",
    sources: [],
    verifiedAt: "2026-12-01",
  };
}

describe("lib/analytics/funnel", () => {
  it("computes 6-stage funnel counts, conversion percentages, and meeting events", () => {
    const matches = [
      makeMatch("m1", "p1", "c1"),
      makeMatch("m2", "p2", "c1"),
      makeMatch("m3", "p3", "c2"),
      makeMatch("m4", "p4", "c2"),
    ];

    const drafts: Draft[] = [
      // p1: drafted -> sent -> opened -> replied -> meeting
      makeDraft({
        id: "d1",
        personId: "p1",
        companyId: "c1",
        status: "replied",
        sentAt: "2026-12-10T06:00:00.000Z",
        repliedAt: "2026-12-10T10:00:00.000Z",
      }),
      // p1 follow-up should roll into d1's thread without inflating drafted count
      makeDraft({
        id: "d1-fu",
        personId: "p1",
        companyId: "c1",
        followUpOfDraftId: "d1",
        status: "draft",
      }),
      // p2: drafted -> sent -> opened
      makeDraft({
        id: "d2",
        personId: "p2",
        companyId: "c1",
        status: "sent",
        sentAt: "2026-12-11T06:00:00.000Z",
      }),
      // p3: drafted only
      makeDraft({
        id: "d3",
        personId: "p3",
        companyId: "c2",
        status: "draft",
      }),
    ];

    const sentEmails: SentEmailRecord[] = [
      {
        id: "s1",
        userId: "u1",
        draftId: "d1",
        gmailMessageId: "gm1",
        threadId: "th1",
        toEmail: "p1@c1.com",
        fromEmail: "me@gmail.com",
        subject: "Hello",
        idempotencyKey: "k1",
        openToken: "t1",
        sentAt: "2026-12-11T05:00:00.000Z",
        repliedAt: "2026-12-11T08:00:00.000Z",
        replyFrom: "p1@c1.com",
      },
      {
        id: "s2",
        userId: "u1",
        draftId: "d2",
        gmailMessageId: "gm2",
        threadId: "th2",
        toEmail: "p2@c1.com",
        fromEmail: "me@gmail.com",
        subject: "Hello",
        idempotencyKey: "k2",
        openToken: "t2",
        sentAt: "2026-12-12T05:00:00.000Z",
        repliedAt: null,
        replyFrom: null,
      },
    ];

    const emailOpens: EmailOpenRecord[] = [
      {
        id: "o1",
        userId: "u1",
        sentEmailId: "s1",
        draftId: "d1",
        openedAt: "2026-12-11T06:00:00.000Z",
        userAgent: null,
      },
      {
        id: "o2",
        userId: "u1",
        sentEmailId: "s2",
        draftId: "d2",
        openedAt: "2026-12-12T06:00:00.000Z",
        userAgent: null,
      },
    ];

    const events: OutreachEvent[] = [
      {
        id: "ev1",
        userId: "u1",
        draftId: "d1",
        personId: "p1",
        companyId: "c1",
        status: "meeting_booked",
        note: "Booked Friday 3pm",
        occurredAt: "2026-12-11T09:00:00.000Z",
      },
    ];

    const nowMs = Date.parse("2026-12-12T10:00:00.000Z"); // 15:30 IST on Dec 12
    const result = computeOutreachFunnel({
      matches,
      drafts,
      events,
      sentEmails,
      emailOpens,
      dailyCap: 20,
      nowMs,
    });

    assert.deepEqual(
      result.stages.map((s) => ({
        id: s.id,
        count: s.count,
        conversionFromPrev: s.conversionFromPrev,
      })),
      [
        { id: "matched", count: 4, conversionFromPrev: null },
        { id: "drafted", count: 3, conversionFromPrev: 75 },
        { id: "sent", count: 2, conversionFromPrev: 67 },
        { id: "opened", count: 2, conversionFromPrev: 100 },
        { id: "replied", count: 1, conversionFromPrev: 50 },
        { id: "meeting", count: 1, conversionFromPrev: 100 },
      ]
    );

    assert.equal(result.sendCap.sentToday, 1);
    assert.equal(result.sendCap.dailyCap, 20);
    assert.equal(result.sendCap.remainingToday, 19);
    assert.equal(result.sendCap.percentUsed, 5);
  });

  it("ranks best tone and best sector by reply rate and marks <3 sends as lowSample", () => {
    const companiesById = new Map<string, Company>([
      ["c-fin", makeCompany("c-fin", "Fintech")],
      ["c-ai", makeCompany("c-ai", "AI Infra")],
    ]);

    const drafts: Draft[] = [
      // 3 short sends in Fintech: 1 reply = 33%
      makeDraft({
        id: "d1",
        personId: "p1",
        companyId: "c-fin",
        tone: "short",
        status: "replied",
        sentAt: "2026-12-01T00:00:00.000Z",
        repliedAt: "2026-12-02T00:00:00.000Z",
      }),
      makeDraft({
        id: "d2",
        personId: "p2",
        companyId: "c-fin",
        tone: "short",
        status: "sent",
        sentAt: "2026-12-01T00:00:00.000Z",
      }),
      makeDraft({
        id: "d3",
        personId: "p3",
        companyId: "c-fin",
        tone: "short",
        status: "sent",
        sentAt: "2026-12-01T00:00:00.000Z",
      }),
      // 2 warm sends in AI Infra: 1 reply = 50% (low sample < 3)
      makeDraft({
        id: "d4",
        personId: "p4",
        companyId: "c-ai",
        tone: "warm",
        status: "replied",
        sentAt: "2026-12-01T00:00:00.000Z",
        repliedAt: "2026-12-02T00:00:00.000Z",
      }),
      makeDraft({
        id: "d5",
        personId: "p5",
        companyId: "c-ai",
        tone: "warm",
        status: "sent",
        sentAt: "2026-12-01T00:00:00.000Z",
      }),
    ];

    const result = computeOutreachFunnel({
      matches: [],
      drafts,
      events: [],
      companiesById,
    });

    assert.equal(result.bestTone?.key, "warm");
    assert.equal(result.bestTone?.replyRate, 50);
    assert.equal(result.bestTone?.lowSample, true);

    assert.equal(result.toneStats[1]?.key, "short");
    assert.equal(result.toneStats[1]?.replyRate, 33);
    assert.equal(result.toneStats[1]?.lowSample, false);

    assert.equal(result.bestSector?.label, "AI Infra");
    assert.equal(result.bestSector?.replyRate, 50);
    assert.equal(result.bestSector?.lowSample, true);

    assert.equal(result.sectorStats[1]?.label, "Fintech");
    assert.equal(result.sectorStats[1]?.lowSample, false);
  });

  it("handles empty user data gracefully with null conversions and null winners", () => {
    const result = computeOutreachFunnel({
      matches: [],
      drafts: [],
      events: [],
    });

    assert.equal(result.stages.length, 6);
    for (const s of result.stages) {
      assert.equal(s.count, 0);
      assert.equal(s.conversionFromPrev, null);
    }
    assert.equal(result.bestTone, null);
    assert.equal(result.bestSector, null);
    assert.equal(result.sendCap.sentToday, 0);
  });
});
