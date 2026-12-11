import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createFileStore } from "@/lib/store";
import {
  DAY_MS,
  FollowUpError,
  addDraftNote,
  buildBoardState,
  computeFollowUpStatus,
  createFollowUpDraft,
  markDraftReplied,
  markDraftSent,
  moveDraftBackToDrafted,
} from "./board";

describe("lib/outreach/board", () => {
  let tmpDir: string;

  before(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-board-test-"));
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("computes Day-3 and Day-7 follow-up due tags accurately", () => {
    const sentAt = "2026-12-01T00:00:00.000Z";
    const sentMs = new Date(sentAt).getTime();

    const day0 = computeFollowUpStatus({ sentAt, now: sentMs });
    assert.equal(day0?.step, 3);
    assert.equal(day0?.isDue, false);
    assert.equal(day0?.tag, "Due in 3 days");

    const day1 = computeFollowUpStatus({ sentAt, now: sentMs + 1 * DAY_MS });
    assert.equal(day1?.daysUntil, 2);
    assert.equal(day1?.tag, "Due in 2 days");

    const day3 = computeFollowUpStatus({ sentAt, now: sentMs + 3 * DAY_MS });
    assert.equal(day3?.step, 3);
    assert.equal(day3?.isDue, true);
    assert.equal(day3?.tag, "Follow-up due");

    // After 1 follow-up is drafted, Day-7 becomes next milestone
    const day4AfterFollowUp = computeFollowUpStatus({
      sentAt,
      now: sentMs + 4 * DAY_MS,
      followUpCount: 1,
    });
    assert.equal(day4AfterFollowUp?.step, 7);
    assert.equal(day4AfterFollowUp?.isDue, false);
    assert.equal(day4AfterFollowUp?.tag, "Due in 3 days");

    const day7 = computeFollowUpStatus({
      sentAt,
      now: sentMs + 7 * DAY_MS,
      followUpCount: 1,
    });
    assert.equal(day7?.step, 7);
    assert.equal(day7?.isDue, true);
    assert.equal(day7?.tag, "Follow-up due");
  });

  it("sorts overdue Sent cards first and transitions across Drafted -> Sent -> Replied -> Drafted", async () => {
    const store = createFileStore(tmpDir);
    const userId = "board-user";
    const now = new Date("2026-12-10T12:00:00.000Z");

    await store.saveDraft(userId, {
      id: "d-recent",
      userId,
      personId: "harshil-mathur",
      companyId: "razorpay",
      subject: "Recent note",
      body: "Hi Harshil",
      status: "draft",
      createdAt: "2026-12-09T00:00:00.000Z",
      updatedAt: "2026-12-09T00:00:00.000Z",
    });

    await store.saveDraft(userId, {
      id: "d-overdue",
      userId,
      personId: "shashank-kumar",
      companyId: "razorpay",
      subject: "Older note",
      body: "Hi Shashank",
      status: "draft",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });

    // Mark d-recent sent 1 day ago (not due) and d-overdue sent 4 days ago (overdue)
    await markDraftSent({
      store,
      userId,
      draftId: "d-recent",
      note: "Sent via Gmail",
      now: "2026-12-09T12:00:00.000Z",
    });
    await markDraftSent({
      store,
      userId,
      draftId: "d-overdue",
      note: "Sent earlier",
      now: "2026-12-06T12:00:00.000Z",
    });

    const people = await store.listPeople();
    const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));

    let [drafts, events] = await Promise.all([
      store.listDrafts(userId),
      store.listOutreachEvents(userId),
    ]);
    let board = buildBoardState({ drafts, events, peopleMap, now });

    assert.equal(board.counts.drafted, 0);
    assert.equal(board.counts.sent, 2);
    assert.equal(board.columns.sent[0]?.draftId, "d-overdue");
    assert.equal(board.columns.sent[0]?.followUp?.tag, "Follow-up due");
    assert.equal(board.columns.sent[1]?.draftId, "d-recent");
    assert.equal(board.columns.sent[1]?.followUp?.tag, "Due in 2 days");

    // Draft follow-up creates a linked Drafted card and logs followup_drafted event
    const followUpRes = await createFollowUpDraft({
      store,
      userId,
      draftId: "d-overdue",
      now: "2026-12-10T12:05:00.000Z",
    });
    assert.ok(followUpRes);
    assert.equal(followUpRes.followUpDraft.followUpOfDraftId, "d-overdue");
    assert.equal(followUpRes.event.status, "followup_drafted");

    // Add note and mark replied
    const noteEvt = await addDraftNote({
      store,
      userId,
      draftId: "d-overdue",
      note: "Pinged on LinkedIn too",
      now: "2026-12-10T12:10:00.000Z",
    });
    assert.equal(noteEvt?.status, "note");

    await markDraftReplied({
      store,
      userId,
      draftId: "d-overdue",
      note: "Asked for intro call",
      now: "2026-12-10T13:00:00.000Z",
    });

    // Move d-recent back to drafted
    await moveDraftBackToDrafted({
      store,
      userId,
      draftId: "d-recent",
      now: "2026-12-10T13:05:00.000Z",
    });

    [drafts, events] = await Promise.all([
      store.listDrafts(userId),
      store.listOutreachEvents(userId),
    ]);
    board = buildBoardState({ drafts, events, peopleMap, now });

    assert.equal(board.counts.drafted, 2); // followUpDraft + d-recent
    assert.equal(board.counts.sent, 0);
    assert.equal(board.counts.replied, 1);
    assert.equal(board.columns.replied[0]?.draftId, "d-overdue");
    assert.equal(board.columns.replied[0]?.latestNote, "Asked for intro call");
    assert.equal(
      board.columns.drafted.find((c) => c.draftId === "d-recent")?.sentAt,
      null
    );
  });

  it("clears stale sentAt on board card when Gmail-sent draft moves back to drafted and guards follow-up on drafted", async () => {
    const store = createFileStore(tmpDir);
    const userId = "board-single-source-user";
    const now = new Date("2026-12-10T12:00:00.000Z");

    await store.saveDraft(userId, {
      id: "d-ssot",
      userId,
      personId: "harshil-mathur",
      companyId: "razorpay",
      subject: "SSOT note",
      body: "Hi Harshil,\n\nQuick note.\n\nBest,",
      status: "draft",
      createdAt: "2026-12-09T00:00:00.000Z",
      updatedAt: "2026-12-09T00:00:00.000Z",
    });

    // Follow-up on unsent draft must fail cleanly with NOT_SENT
    await assert.rejects(
      () => createFollowUpDraft({ store, userId, draftId: "d-ssot" }),
      (err: unknown) =>
        err instanceof FollowUpError &&
        err.code === "NOT_SENT" &&
        err.message === "Send the first email before writing a follow-up."
    );

    // Simulate Gmail send record + markDraftSent
    await store.saveSentEmail(userId, {
      id: "se-ssot",
      userId,
      draftId: "d-ssot",
      gmailMessageId: "gm-ssot",
      threadId: "thr-ssot",
      toEmail: "harshil@razorpay.com",
      fromEmail: "me@example.com",
      subject: "SSOT note",
      idempotencyKey: "k-ssot",
      openToken: null,
      sentAt: "2026-12-09T10:00:00.000Z",
      repliedAt: null,
      replyFrom: null,
    });
    await markDraftSent({
      store,
      userId,
      draftId: "d-ssot",
      now: "2026-12-09T10:00:00.000Z",
    });

    // Move back to drafted -> draft.sentAt and board card sentAt must both be null
    await moveDraftBackToDrafted({
      store,
      userId,
      draftId: "d-ssot",
      now: "2026-12-10T10:00:00.000Z",
    });

    const people = await store.listPeople();
    const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
    const [drafts, events, sentEmails] = await Promise.all([
      store.listDrafts(userId),
      store.listOutreachEvents(userId),
      store.listSentEmails(userId),
    ]);
    const board = buildBoardState({ drafts, events, peopleMap, sentEmails, now });
    const card = board.columns.drafted.find((c) => c.draftId === "d-ssot");
    assert.ok(card);
    assert.equal(card.sentAt, null);
    assert.equal(card.repliedAt, null);

    // Follow-up after moving back to drafted must also fail with NOT_SENT
    await assert.rejects(
      () => createFollowUpDraft({ store, userId, draftId: "d-ssot" }),
      (err: unknown) => err instanceof FollowUpError && err.code === "NOT_SENT"
    );
  });
});
