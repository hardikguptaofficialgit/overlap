import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { createRateLimiter } from "@/lib/rate-limit";
import { createFileStore } from "@/lib/store";
import type { Draft } from "@/lib/types";
import { batchDraftCreateSchema } from "@/lib/validation";
import { planBatchDraftItems, runBatchDraft } from "./batch";

describe("lib/draft/batch", () => {
  it("validates batch payload bounds (empty rejected, >10 rejected, 1..10 accepted)", () => {
    const empty = batchDraftCreateSchema.safeParse({ personIds: [] });
    assert.equal(empty.success, false);

    const eleven = batchDraftCreateSchema.safeParse({
      personIds: Array.from({ length: 11 }, (_, idx) => `p-${idx}`),
    });
    assert.equal(eleven.success, false);

    const valid = batchDraftCreateSchema.safeParse({
      personIds: ["p-1", "p-2"],
    });
    assert.equal(valid.success, true);
  });

  it("skips DNC emails, DNC company domains, existing drafts, duplicates, and missing founders", async () => {
    const store = createFileStore(
      await mkdtemp(path.join(os.tmpdir(), "overlap-batch-plan-"))
    );
    const people = await store.listPeople();
    assert.ok(people.length >= 4);

    const peopleById = new Map(people.map((entry) => [entry.person.id, entry]));
    const dncPerson = people.find((entry) => Boolean(entry.person.email)) ?? people[0]!;
    const domainBlocked = people.find((entry) => entry.person.id !== dncPerson.person.id)!;
    const existingPerson = people.find(
      (entry) =>
        entry.person.id !== dncPerson.person.id &&
        entry.person.id !== domainBlocked.person.id
    )!;
    const okPerson = people.find(
      (entry) =>
        entry.person.id !== dncPerson.person.id &&
        entry.person.id !== domainBlocked.person.id &&
        entry.person.id !== existingPerson.person.id
    )!;

    const domainHostname = new URL(
      /^https?:\/\//i.test(domainBlocked.company.website)
        ? domainBlocked.company.website
        : `https://${domainBlocked.company.website}`
    ).hostname
      .toLowerCase()
      .replace(/^www\./, "");

    const existingDraft: Draft = {
      id: "draft-existing",
      userId: "u1",
      personId: existingPerson.person.id,
      companyId: existingPerson.company.id,
      subject: "Hi",
      body: "Body",
      status: "draft",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const plan = planBatchDraftItems({
      personIds: [
        dncPerson.person.id,
        domainBlocked.person.id,
        existingPerson.person.id,
        okPerson.person.id,
        okPerson.person.id,
        "missing-person-id",
      ],
      peopleById,
      existingDrafts: [existingDraft],
      dncEntries: [
        ...(dncPerson.person.email
          ? [
              {
                id: "dnc-1",
                userId: "u1",
                entry: dncPerson.person.email.toLowerCase(),
                kind: "email" as const,
                createdAt: "2026-12-01T00:00:00.000Z",
              },
            ]
          : []),
        {
          id: "dnc-2",
          userId: "u1",
          entry: `@${domainHostname}`,
          kind: "domain" as const,
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    });

    assert.equal(plan[0]?.action, "skip");
    assert.equal(plan[1]?.action, "skip");
    assert.equal(plan[2]?.action, "skip");
    assert.equal(plan[3]?.action, "create");
    assert.equal(plan[4]?.action, "skip");
    assert.equal(plan[5]?.action, "skip");
  });

  it("creates grounded drafts via template fallback and enforces per-user AI rate limit", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-batch-run-"));
    try {
      const store = createFileStore(tmpDir);
      const people = await store.listPeople();
      const first = people[0]!;
      const second = people[1]!;

      const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 1 });
      const asyncLimiter = {
        check: async (key: string, now?: number) => limiter.check(key, now),
      };

      const outcome = await runBatchDraft({
        userId: "user-batch-1",
        sessionUserName: "Riya",
        personIds: [first.person.id, second.person.id],
        store,
        rateLimiter: asyncLimiter,
        apiKey: null,
        metaApiKey: null,
      });

      assert.equal(outcome.rateLimitedResponse, undefined);
      assert.equal(outcome.draftIds?.length, 1);
      assert.equal(outcome.results?.[0]?.personId, first.person.id);
      assert.ok(outcome.results?.[0]?.draftId);
      assert.equal(outcome.results?.[0]?.error, null);
      assert.equal(outcome.results?.[1]?.draftId, null);
      assert.ok(outcome.results?.[1]?.error);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
