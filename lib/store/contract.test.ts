import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import * as schema from "@/lib/schema";
import { listEnrichedMatchesForUser } from "@/lib/matches-service";
import {
  buildBoardState,
  createFollowUpDraft,
  filterActiveDrafts,
} from "@/lib/outreach/board";
import { createDrizzleStore, DrizzleOverlapStore } from "./drizzle";
import { createFileStore, createStore, type OverlapStore } from "./index";

function runStoreContractSuite(
  name: string,
  setup: () => Promise<{
    store: OverlapStore;
    userA: string;
    userB: string;
    cleanup: () => Promise<void>;
  }>,
  options?: { skip?: boolean }
) {
  describe(`OverlapStore contract (${name})`, { skip: options?.skip }, () => {
    let store: OverlapStore;
    let userA: string;
    let userB: string;
    let cleanup: () => Promise<void>;

    before(async () => {
      const ctx = await setup();
      store = ctx.store;
      userA = ctx.userA;
      userB = ctx.userB;
      cleanup = ctx.cleanup;
    });

    after(async () => {
      await cleanup();
    });

    it("serves read-only startup companies and founders", async () => {
      const meta = await store.getDatasetMeta();
      assert.ok(meta.count >= 40);

      const companies = await store.listCompanies();
      assert.ok(companies.length >= 40);

      const firstCompany = companies[0]!;
      const byId = await store.getCompany(firstCompany.id);
      assert.equal(byId?.id, firstCompany.id);

      const withFounders = await store.getCompanyWithFounders(firstCompany.id);
      assert.ok(withFounders);
      assert.ok(withFounders.founders.length >= 1);

      const people = await store.listPeople();
      assert.ok(people.length >= 40);
      const firstPerson = people[0]!;
      const fetchedPerson = await store.getPerson(firstPerson.person.id);
      assert.equal(fetchedPerson?.person.id, firstPerson.person.id);

      const searched = await store.searchPeople(firstPerson.person.name);
      assert.ok(
        searched.some((entry) => entry.person.id === firstPerson.person.id)
      );

      assert.ok((await store.listSectors()).length > 0);
      assert.ok((await store.listCities()).length > 0);
      assert.ok((await store.listStages()).length > 0);
    });

    it("persists and isolates profiles, facts, matches, drafts, and outreach events per user", async () => {
      const now = new Date("2026-12-05T10:00:00.000Z").toISOString();

      await store.saveProfile(userA, {
        id: `prof-${userA}`,
        userId: userA,
        name: "Alice",
        email: "alice@example.com",
        headline: "IIT Bombay · Fintech",
        summary: "Payments infra",
        skills: ["TypeScript", "Postgres"],
        targetSectors: ["Fintech"],
        targetCities: ["Bengaluru"],
        proofOfWork: "Built UPI reconciliation engine",
        cvFileName: null,
        cvText: "IIT Bombay\nTypeScript\nPostgres",
        answers: {
          hometown: "Pune",
          collegeCity: "Mumbai",
          activities: "Open source",
          interests: "Payments",
          targetSectors: ["Fintech"],
        },
        updatedAt: now,
      });

      const savedProfileA = await store.getProfile(userA);
      assert.equal(savedProfileA?.name, "Alice");
      assert.equal(savedProfileA?.answers?.hometown, "Pune");
      assert.equal(savedProfileA?.cvText, "IIT Bombay\nTypeScript\nPostgres");
      assert.equal(await store.getProfile(userB), null);

      const profileFactId = `fact-prof-${userA}`;
      const personFactId = `fact-person-${userA}`;
      await store.saveFact(userA, {
        id: profileFactId,
        userId: userA,
        personId: null,
        companyId: null,
        label: "skill",
        value: "TypeScript",
        source: "cv",
        verified: true,
        createdAt: now,
      });
      await store.saveFact(userA, {
        id: personFactId,
        userId: userA,
        personId: "harshil-mathur",
        companyId: "razorpay",
        label: "other",
        value: "Met at demo day",
        source: "manual",
        verified: true,
        createdAt: now,
      });

      assert.equal((await store.listFacts(userA)).length, 2);
      assert.equal((await store.listFacts(userA, "harshil-mathur")).length, 1);
      assert.deepEqual(await store.listFacts(userB), []);
      assert.equal(await store.deleteFact(userB, profileFactId), false);

      const replacementId = `fact-replaced-${userA}`;
      await store.replaceProfileFacts(userA, [
        {
          id: replacementId,
          userId: userA,
          personId: null,
          companyId: null,
          label: "skill",
          value: "Postgres",
          source: "manual",
          verified: true,
          createdAt: now,
        },
      ]);
      const factsAfterReplace = await store.listFacts(userA);
      assert.deepEqual(
        factsAfterReplace.map((f) => f.id).sort(),
        [personFactId, replacementId].sort()
      );
      assert.equal(await store.deleteFact(userA, replacementId), true);
      assert.equal(await store.deleteFact(userA, replacementId), false);

      await store.saveMatches(userA, [
        {
          id: `${userA}::harshil-mathur`,
          userId: userA,
          personId: "harshil-mathur",
          companyId: "razorpay",
          score: 25,
          reasons: [
            {
              kind: "location",
              userFact: "Bengaluru",
              personFact: "Bengaluru",
              label: "Same city: Bengaluru",
              weight: 15,
              source: "Your profile: Bengaluru",
            },
          ],
          sharedPoints: ["Same city: Bengaluru"],
          computedAt: now,
        },
      ]);
      assert.equal((await store.listMatches(userA)).length, 1);
      assert.deepEqual(await store.listMatches(userB), []);

      // Re-saving matches replaces the user's prior match set
      await store.saveMatches(userA, []);
      assert.deepEqual(await store.listMatches(userA), []);

      const draftId = `draft-${userA}`;
      await store.saveDraft(userA, {
        id: draftId,
        userId: userA,
        personId: "harshil-mathur",
        companyId: "razorpay",
        toEmail: null,
        subject: "Quick note",
        body: "Hi Harshil, saw Razorpay's recent launch.",
        status: "draft",
        tone: "short",
        engine: "template",
        seed: 1,
        generatedSubject: "Quick note",
        generatedBody: "Hi Harshil, saw Razorpay's recent launch.",
        generatedSentences: [
          {
            text: "Hi Harshil, saw Razorpay's recent launch.",
            factIds: ["f1"],
            neutral: false,
          },
        ],
        createdAt: now,
        updatedAt: now,
      });

      const fetchedDraft = await store.getDraft(userA, draftId);
      assert.equal(fetchedDraft?.subject, "Quick note");
      assert.equal(fetchedDraft?.tone, "short");
      assert.equal(fetchedDraft?.seed, 1);
      assert.equal(await store.getDraft(userB, draftId), null);
      assert.deepEqual(await store.listDrafts(userB), []);

      const updatedTime = new Date("2026-12-05T11:00:00.000Z").toISOString();
      await store.saveDraft(userA, {
        ...fetchedDraft!,
        status: "sent",
        sentAt: updatedTime,
        providerMessageId: "msg-123",
        updatedAt: updatedTime,
      });
      const updatedDraft = await store.getDraft(userA, draftId);
      assert.equal(updatedDraft?.status, "sent");
      assert.equal(updatedDraft?.providerMessageId, "msg-123");

      const eventId = `evt-${userA}`;
      await store.saveOutreachEvent(userA, {
        id: eventId,
        userId: userA,
        draftId,
        personId: "harshil-mathur",
        companyId: "razorpay",
        status: "sent",
        note: "Sent test email",
        occurredAt: updatedTime,
      });
      assert.equal((await store.listOutreachEvents(userA)).length, 1);
      assert.deepEqual(await store.listOutreachEvents(userB), []);

      // Batch save profile, facts, and matches atomically
      const bundledFactId = `fact-bundle-${userA}`;
      await store.saveProfileWithFactsAndMatches(userA, {
        profile: {
          ...savedProfileA!,
          headline: "IIT Bombay · Fintech · Updated",
          updatedAt: updatedTime,
        },
        facts: [
          {
            id: bundledFactId,
            userId: userA,
            personId: null,
            companyId: null,
            label: "skill",
            value: "TypeScript",
            source: "cv",
            verified: true,
            createdAt: updatedTime,
          },
        ],
        matches: [
          {
            id: `${userA}::harshil-mathur`,
            userId: userA,
            personId: "harshil-mathur",
            companyId: "razorpay",
            score: 30,
            reasons: [
              {
                kind: "skill",
                userFact: "TypeScript",
                personFact: "TypeScript",
                label: "Shared skill: TypeScript",
                weight: 15,
                source: "Your profile: TypeScript",
              },
            ],
            sharedPoints: ["Shared skill: TypeScript"],
            computedAt: updatedTime,
          },
        ],
      });
      const bundledProfile = await store.getProfile(userA);
      assert.equal(bundledProfile?.headline, "IIT Bombay · Fintech · Updated");
      const bundledFacts = await store.listFacts(userA);
      assert.ok(bundledFacts.some((f) => f.id === bundledFactId));
      assert.ok(bundledFacts.some((f) => f.id === personFactId));
      assert.equal((await store.listMatches(userA)).length, 1);
      assert.deepEqual(await store.listMatches(userB), []);
    });

    it("persists and isolates integrations, settings, do_not_contact, sent_emails, and email_opens", async () => {
      const now = new Date("2026-12-10T10:00:00.000Z").toISOString();

      // Integration
      assert.equal(await store.getIntegration(userA, "google"), null);
      await store.saveIntegration(userA, {
        id: `int-${userA}`,
        userId: userA,
        provider: "google",
        grantedScopes: ["openid", "email", "https://www.googleapis.com/auth/gmail.send"],
        accessTokenEncrypted: "enc-access",
        refreshTokenEncrypted: "enc-refresh",
        expiresAt: now,
        googleEmail: "alice@gmail.com",
        status: "connected",
        createdAt: now,
        updatedAt: now,
      });
      const intA = await store.getIntegration(userA, "google");
      assert.equal(intA?.googleEmail, "alice@gmail.com");
      assert.equal(intA?.status, "connected");
      assert.equal(await store.getIntegration(userB, "google"), null);

      // Settings defaults & updates
      const defaultSettingsB = await store.getUserSettings(userB);
      assert.equal(defaultSettingsB.openTracking, false);
      assert.equal(defaultSettingsB.autoCalendar, false);
      assert.equal(defaultSettingsB.agentMode, "ask");
      assert.equal(defaultSettingsB.lastReplySyncAt, null);
      const updatedSettingsA = await store.saveUserSettings(userA, {
        openTracking: true,
        autoCalendar: true,
        agentMode: "auto",
        lastReplySyncAt: now,
      });
      assert.equal(updatedSettingsA.openTracking, true);
      assert.equal(updatedSettingsA.autoCalendar, true);
      assert.equal(updatedSettingsA.agentMode, "auto");
      assert.equal(updatedSettingsA.lastReplySyncAt, now);
      assert.equal((await store.getUserSettings(userB)).openTracking, false);
      assert.equal((await store.getUserSettings(userB)).autoCalendar, false);
      assert.equal((await store.getUserSettings(userB)).agentMode, "ask");

      // Do-not-contact
      const dnc1 = await store.saveDoNotContact(userA, {
        id: `dnc-1-${userA}`,
        userId: userA,
        entry: "No@Example.com",
        kind: "email",
        reason: "Bounced",
        createdAt: now,
      });
      assert.equal(dnc1.entry, "no@example.com");
      const dnc2 = await store.saveDoNotContact(userA, {
        id: `dnc-2-${userA}`,
        userId: userA,
        entry: "@Blocked.org",
        kind: "domain",
        createdAt: now,
      });
      assert.equal((await store.listDoNotContact(userA)).length, 2);
      assert.deepEqual(await store.listDoNotContact(userB), []);
      assert.equal(await store.deleteDoNotContact(userB, dnc2.id), false);
      assert.equal(await store.deleteDoNotContact(userA, dnc2.id), true);
      assert.equal((await store.listDoNotContact(userA)).length, 1);

      // Sent emails + open tracking token lookup
      const sentDraftId = `sent-draft-${userA}`;
      await store.saveDraft(userA, {
        id: sentDraftId,
        userId: userA,
        personId: "harshil-mathur",
        companyId: "razorpay",
        toEmail: "harshil@razorpay.com",
        subject: "Hello",
        body: "Hi Harshil",
        status: "sent",
        sentAt: now,
        createdAt: now,
        updatedAt: now,
      });
      const token = `tok-${randomUUID()}`;
      const sentRec = await store.saveSentEmail(userA, {
        id: `se-${userA}`,
        userId: userA,
        draftId: sentDraftId,
        gmailMessageId: "gm-1",
        threadId: "th-1",
        toEmail: "harshil@razorpay.com",
        fromEmail: "alice@gmail.com",
        subject: "Hello",
        idempotencyKey: `idem-${userA}`,
        openToken: token,
        sentAt: now,
        repliedAt: null,
        replyFrom: null,
      });
      assert.equal((await store.getSentEmailByDraftId(userA, sentDraftId))?.threadId, "th-1");
      assert.equal(
        (await store.getSentEmailByIdempotencyKey(userA, `idem-${userA}`))?.id,
        sentRec.id
      );
      assert.equal(await store.getSentEmailByIdempotencyKey(userB, `idem-${userA}`), null);
      assert.equal((await store.getSentEmailByOpenToken(token))?.id, sentRec.id);
      assert.equal(await store.getSentEmailByOpenToken("nonexistent"), null);

      // Email opens
      await store.saveEmailOpen(userA, {
        id: `open-${userA}`,
        userId: userA,
        sentEmailId: sentRec.id,
        draftId: sentDraftId,
        openedAt: new Date("2026-12-10T10:01:00.000Z").toISOString(),
        userAgent: "Mozilla/5.0",
      });
      assert.equal((await store.listEmailOpens(userA, sentRec.id)).length, 1);
      assert.deepEqual(await store.listEmailOpens(userB), []);

      // Tasks CRUD & isolation
      const task1 = await store.saveTask(userA, {
        id: `task-1-${userA}`,
        userId: userA,
        draftId: sentDraftId,
        personId: "harshil-mathur",
        title: "Day 3 follow-up: Harshil Mathur (Razorpay)",
        notes: "Draft: Hello",
        dueAt: new Date("2026-12-13T04:30:00.000Z").toISOString(),
        kind: "followup_day3",
        status: "open",
        calendarEventId: null,
        calendarSyncedAt: null,
        createdAt: now,
      });
      assert.equal(task1.kind, "followup_day3");
      assert.equal((await store.listTasks(userA)).length, 1);
      assert.equal((await store.getTask(userA, task1.id))?.title, task1.title);
      assert.equal(await store.getTask(userB, task1.id), null);
      assert.deepEqual(await store.listTasks(userB), []);
      assert.equal(await store.deleteTask(userB, task1.id), false);

      const updatedTask1 = await store.saveTask(userA, {
        ...task1,
        status: "done",
        calendarEventId: "cal-evt-1",
        calendarSyncedAt: now,
      });
      assert.equal(updatedTask1.status, "done");
      assert.equal(updatedTask1.calendarEventId, "cal-evt-1");
      assert.equal(await store.deleteTask(userA, task1.id), true);
      assert.equal(await store.deleteTask(userA, task1.id), false);
      assert.deepEqual(await store.listTasks(userA), []);

      // API tokens CRUD, hash lookup & isolation
      const tokenHash = `hash-${randomUUID()}`;
      const apiTokenA = await store.saveApiToken(userA, {
        id: `tok-1-${userA}`,
        userId: userA,
        name: "Claude Code",
        prefix: "ovl_1234",
        hash: tokenHash,
        scopes: ["read", "draft"],
        createdAt: now,
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
      });
      assert.equal(apiTokenA.name, "Claude Code");
      assert.deepEqual(apiTokenA.scopes, ["read", "draft"]);
      assert.equal((await store.listApiTokens(userA)).length, 1);
      assert.equal((await store.getApiToken(userA, apiTokenA.id))?.prefix, "ovl_1234");
      assert.equal(await store.getApiToken(userB, apiTokenA.id), null);
      assert.deepEqual(await store.listApiTokens(userB), []);
      assert.equal((await store.getApiTokenByHash(tokenHash))?.userId, userA);
      assert.equal(await store.getApiTokenByHash("unknown-hash"), null);

      await store.saveApiToken(userA, {
        ...apiTokenA,
        lastUsedAt: now,
        revokedAt: now,
      });
      assert.equal((await store.getApiToken(userA, apiTokenA.id))?.revokedAt, now);

      // Pending sends CRUD & isolation
      const pendingA = await store.savePendingSend(userA, {
        id: `ps-1-${userA}`,
        userId: userA,
        draftId: sentDraftId,
        to: "harshil@razorpay.com",
        subject: "Hello",
        createdAt: now,
        status: "pending",
        tokenId: apiTokenA.id,
        idempotencyKey: `ps-idem-${userA}`,
      });
      assert.equal(pendingA.status, "pending");
      assert.equal((await store.listPendingSends(userA)).length, 1);
      assert.equal((await store.getPendingSend(userA, pendingA.id))?.to, "harshil@razorpay.com");
      assert.equal(await store.getPendingSend(userB, pendingA.id), null);
      assert.deepEqual(await store.listPendingSends(userB), []);
      const updatedPendingA = await store.savePendingSend(userA, {
        ...pendingA,
        status: "sent",
        resolvedAt: now,
        gmailMessageId: "gm-pending-1",
      });
      assert.equal(updatedPendingA.status, "sent");
      assert.equal(updatedPendingA.gmailMessageId, "gm-pending-1");

      // Delete integration
      assert.equal(await store.deleteIntegration(userB, "google"), false);
      assert.equal(await store.deleteIntegration(userA, "google"), true);
      assert.equal(await store.getIntegration(userA, "google"), null);
    });

    it("rejects empty userId", async () => {
      await assert.rejects(() => store.getProfile(""));
      await assert.rejects(() => store.listFacts("   "));
    });

    it("skips orphan matches, drafts, and outreach rows referencing removed companies or founders", async () => {
      const now = new Date("2026-12-06T10:00:00.000Z").toISOString();

      for (const removedCompanyId of ["cred", "setu"]) {
        assert.equal(await store.getCompany(removedCompanyId), null);
        assert.equal(
          await store.getCompanyWithFounders(removedCompanyId),
          null
        );
      }
      for (const removedPersonId of [
        "kunal-shah",
        "sahil-kini",
        "nikhil-kumar",
        "nandan-reddy",
        "ramanathan-rv",
        "akash-singh-observe",
      ]) {
        assert.equal(await store.getPerson(removedPersonId), null);
      }

      await store.saveProfile(userB, {
        id: `prof-orphan-${userB}`,
        userId: userB,
        name: "Bob",
        email: "bob@example.com",
        headline: "IIT Roorkee · Fintech",
        summary: "Payments",
        skills: ["TypeScript"],
        targetSectors: ["Fintech"],
        targetCities: ["Bengaluru"],
        proofOfWork: "Built payment gateway",
        cvFileName: null,
        updatedAt: now,
      });

      await store.saveMatches(userB, [
        {
          id: `${userB}::kunal-shah`,
          userId: userB,
          personId: "kunal-shah",
          companyId: "cred",
          score: 40,
          reasons: [
            {
              kind: "sector",
              userFact: "Fintech",
              personFact: "Fintech",
              label: "Same sector: Fintech",
              weight: 10,
              source: "Your profile: Fintech",
            },
          ],
          sharedPoints: ["Same sector: Fintech"],
          computedAt: now,
        },
        {
          id: `${userB}::akash-singh-observe`,
          userId: userB,
          personId: "akash-singh-observe",
          companyId: "observe-ai",
          score: 30,
          reasons: [
            {
              kind: "location",
              userFact: "Bengaluru",
              personFact: "Bengaluru",
              label: "Same city: Bengaluru",
              weight: 15,
              source: "Your profile: Bengaluru",
            },
          ],
          sharedPoints: ["Same city: Bengaluru"],
          computedAt: now,
        },
        {
          id: `${userB}::harshil-mathur`,
          userId: userB,
          personId: "harshil-mathur",
          companyId: "razorpay",
          score: 25,
          reasons: [
            {
              kind: "location",
              userFact: "Bengaluru",
              personFact: "Bengaluru",
              label: "Same city: Bengaluru",
              weight: 15,
              source: "Your profile: Bengaluru",
            },
          ],
          sharedPoints: ["Same city: Bengaluru"],
          computedAt: now,
        },
      ]);

      const enrichedMatches = await listEnrichedMatchesForUser(userB, store);
      assert.deepEqual(
        enrichedMatches.matches.map((m) => m.personId),
        ["harshil-mathur"]
      );

      const orphanDraftId = `orphan-draft-${userB}`;
      const orphanFounderDraftId = `orphan-founder-draft-${userB}`;
      const validDraftId = `valid-draft-${userB}`;
      await store.saveDraft(userB, {
        id: orphanDraftId,
        userId: userB,
        personId: "kunal-shah",
        companyId: "cred",
        subject: "Orphan startup",
        body: "Hello",
        status: "sent",
        sentAt: now,
        createdAt: now,
        updatedAt: now,
      });
      await store.saveDraft(userB, {
        id: orphanFounderDraftId,
        userId: userB,
        personId: "nandan-reddy",
        companyId: "swiggy",
        subject: "Orphan founder",
        body: "Hello",
        status: "draft",
        createdAt: now,
        updatedAt: now,
      });
      await store.saveDraft(userB, {
        id: validDraftId,
        userId: userB,
        personId: "harshil-mathur",
        companyId: "razorpay",
        subject: "Valid draft",
        body: "Hi Harshil",
        status: "draft",
        createdAt: now,
        updatedAt: now,
      });

      await store.saveOutreachEvent(userB, {
        id: `orphan-evt-${userB}`,
        userId: userB,
        draftId: orphanDraftId,
        personId: "kunal-shah",
        companyId: "cred",
        status: "sent",
        note: "Sent earlier",
        occurredAt: now,
      });

      const [drafts, events, people] = await Promise.all([
        store.listDrafts(userB),
        store.listOutreachEvents(userB),
        store.listPeople(),
      ]);
      const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));

      const activeDrafts = filterActiveDrafts(drafts, peopleMap);
      assert.deepEqual(
        activeDrafts.map((d) => d.id),
        [validDraftId]
      );

      const board = buildBoardState({ drafts, events, peopleMap, now });
      assert.equal(board.counts.total, 1);
      assert.equal(board.counts.sent, 0);
      assert.equal(board.counts.drafted, 1);
      assert.equal(board.columns.drafted[0]?.draftId, validDraftId);

      assert.equal(
        await createFollowUpDraft({ store, userId: userB, draftId: orphanDraftId }),
        null
      );
    });
  });
}

runStoreContractSuite("FileOverlapStore", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-contract-"));
  const suffix = randomUUID();
  return {
    store: createFileStore(tmpDir),
    userA: `contract-a-${suffix}`,
    userB: `contract-b-${suffix}`,
    cleanup: async () => {
      await rm(tmpDir, { recursive: true, force: true });
    },
  };
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();

runStoreContractSuite(
  "DrizzleOverlapStore",
  async () => {
    const url = testDatabaseUrl!;
    const db = getDb(url);
    const suffix = randomUUID();
    const userA = `contract-pg-a-${suffix}`;
    const userB = `contract-pg-b-${suffix}`;

    await db
      .insert(schema.users)
      .values([
        { id: userA, email: `${userA}@example.test`, name: "Contract A" },
        { id: userB, email: `${userB}@example.test`, name: "Contract B" },
      ])
      .onConflictDoNothing();

    return {
      store: createDrizzleStore(url),
      userA,
      userB,
      cleanup: async () => {
        await db
          .delete(schema.users)
          .where(inArray(schema.users.id, [userA, userB]));
      },
    };
  },
  { skip: !testDatabaseUrl }
);

describe("createStore factory selection", () => {
  it("selects DrizzleOverlapStore lazily when DATABASE_URL is set, else FileOverlapStore", () => {
    const previous = process.env.DATABASE_URL;
    try {
      delete process.env.DATABASE_URL;
      const localStore = createStore();
      assert.equal(localStore instanceof DrizzleOverlapStore, false);

      // Unreachable port proves construction is lazy and opens no socket.
      process.env.DATABASE_URL =
        "postgresql://postgres:postgres@127.0.0.1:59999/overlap_unused";
      const pgStore = createStore();
      assert.equal(pgStore instanceof DrizzleOverlapStore, true);
    } finally {
      if (previous === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previous;
      }
    }
  });
});
