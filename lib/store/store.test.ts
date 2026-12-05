import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createFileStore } from "./index";

describe("FileOverlapStore per-user isolation", () => {
  let tmpDir: string;

  before(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-store-test-"));
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("isolates profiles, facts, matches, drafts, and outreach events between users", async () => {
    const store = createFileStore(tmpDir);
    const userA = "user-alpha";
    const userB = "user-beta";
    const now = new Date().toISOString();

    await store.saveProfile(userA, {
      id: "prof-a",
      userId: userA,
      name: "Alice",
      email: "alice@example.com",
      headline: "IIT Bombay · Fintech",
      summary: "Payments infra",
      skills: ["TypeScript"],
      targetSectors: ["Fintech"],
      targetCities: ["Bengaluru"],
      proofOfWork: "Built UPI parser",
      cvFileName: null,
      updatedAt: now,
    });

    await store.saveFact(userA, {
      id: "fact-a-1",
      userId: userA,
      personId: null,
      companyId: null,
      label: "skill",
      value: "TypeScript",
      source: "manual",
      verified: true,
      createdAt: now,
    });

    await store.saveMatches(userA, [
      {
        id: "match-a-1",
        userId: userA,
        personId: "founder-1",
        companyId: "company-1",
        score: 15,
        reasons: [
          {
            kind: "location",
            userFact: "Bengaluru",
            personFact: "Bengaluru",
            label: "Same city: Bengaluru",
            weight: 15,
            source: "Your profile: Bengaluru · Public info: company site (https://example.com)",
          },
        ],
        sharedPoints: ["Same city: Bengaluru"],
        computedAt: now,
      },
    ]);

    await store.saveDraft(userA, {
      id: "draft-a-1",
      userId: userA,
      personId: "founder-1",
      companyId: "company-1",
      subject: "Hello from Alice",
      body: "Secret draft for A",
      status: "draft",
      createdAt: now,
      updatedAt: now,
    });

    await store.saveOutreachEvent(userA, {
      id: "evt-a-1",
      userId: userA,
      draftId: "draft-a-1",
      personId: "founder-1",
      companyId: "company-1",
      status: "drafted",
      note: "A event",
      occurredAt: now,
    });

    // User B cannot read any of User A's records
    assert.equal(await store.getProfile(userB), null);
    assert.deepEqual(await store.listFacts(userB), []);
    assert.deepEqual(await store.listMatches(userB), []);
    assert.deepEqual(await store.listDrafts(userB), []);
    assert.equal(await store.getDraft(userB, "draft-a-1"), null);
    assert.deepEqual(await store.listOutreachEvents(userB), []);

    // User B cannot delete User A's fact
    assert.equal(await store.deleteFact(userB, "fact-a-1"), false);
    assert.equal((await store.listFacts(userA)).length, 1);

    // User B writing own profile/facts/drafts/events does not touch User A
    await store.saveProfile(userB, {
      id: "prof-b",
      userId: userB,
      name: "Bob",
      email: "bob@example.com",
      headline: "NIT Surathkal",
      summary: "Dev tools",
      skills: ["Go"],
      targetSectors: ["Dev Tools"],
      targetCities: ["Pune"],
      proofOfWork: "",
      cvFileName: null,
      updatedAt: now,
    });
    await store.saveFact(userB, {
      id: "fact-b-1",
      userId: userB,
      personId: null,
      companyId: null,
      label: "skill",
      value: "Go",
      source: "cv",
      verified: true,
      createdAt: now,
    });

    const profileA = await store.getProfile(userA);
    const profileB = await store.getProfile(userB);
    assert.equal(profileA?.name, "Alice");
    assert.equal(profileB?.name, "Bob");
    assert.deepEqual(
      (await store.listFacts(userA)).map((f) => f.value),
      ["TypeScript"]
    );
    assert.deepEqual(
      (await store.listFacts(userB)).map((f) => f.value),
      ["Go"]
    );
  });

  it("keeps startup companies and founders global and rejects unsafe userId paths", async () => {
    const store = createFileStore(tmpDir);
    const companies = await store.listCompanies();
    const people = await store.listPeople();
    assert.ok(companies.length >= 40);
    assert.ok(people.length >= 40);

    await assert.rejects(() => store.getProfile("../escape"));
    await assert.rejects(() => store.listFacts(""));
    await assert.rejects(() => store.listDrafts("a/b"));
  });
});
