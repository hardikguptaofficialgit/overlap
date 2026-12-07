import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchesPreviewSchema,
  parseBrowseParams,
  parseCvJsonSchema,
  parseCvMultipartMetaSchema,
  parseFactActionPayload,
  profilePutSchema,
  routeIdSchema,
} from "./validation";

describe("validation schemas", () => {
  it("validates profilePutSchema and rejects empty name or bad email", () => {
    const ok = profilePutSchema.safeParse({
      name: "  Aarav Mehta ",
      email: "",
      cvText: "IIT Delhi",
      answers: { hometown: "Jaipur", targetSectors: ["Fintech", "Fintech"] },
      facts: [{ kind: "skill", value: "TypeScript", source: "cv" }],
    });
    assert.equal(ok.success, true);
    if (ok.success) {
      assert.equal(ok.data.name, "Aarav Mehta");
      assert.equal(ok.data.email, null);
      assert.deepEqual(ok.data.answers.targetSectors, ["Fintech"]);
    }

    assert.equal(profilePutSchema.safeParse({ name: "   " }).success, false);
    assert.equal(
      profilePutSchema.safeParse({ name: "Aarav", email: "bad-email" }).success,
      false
    );
  });

  it("validates fact actions including aliases and rejects short values", () => {
    const added = parseFactActionPayload({
      action: "add",
      kind: "skill",
      value: "Rust",
    });
    assert.equal(added.success, true);

    const edited = parseFactActionPayload({
      action: "update",
      id: "fact-1",
      value: "PostgreSQL",
    });
    assert.equal(edited.success, true);
    if (edited.success) {
      assert.equal(edited.data.action, "edit");
    }

    const tooShort = parseFactActionPayload({ action: "add", value: "a" });
    assert.equal(tooShort.success, false);

    const badAction = parseFactActionPayload({ action: "drop" });
    assert.equal(badAction.success, false);
  });

  it("validates CV text/metadata, browse params, and route IDs", () => {
    assert.equal(parseCvJsonSchema.safeParse({ text: "   " }).success, false);
    assert.equal(
      parseCvMultipartMetaSchema.safeParse({
        name: "cv.txt",
        type: "text/plain",
        size: 100,
      }).success,
      false
    );
    assert.equal(
      parseCvMultipartMetaSchema.safeParse({
        name: "resume.pdf",
        type: "application/pdf",
        size: 1024,
      }).success,
      true
    );

    const browse = parseBrowseParams({
      q: ["  razorpay  "],
      sector: "Fintech",
      city: undefined,
    });
    assert.deepEqual(browse, {
      q: "razorpay",
      sector: "Fintech",
      city: "",
    });

    assert.equal(routeIdSchema.safeParse("razorpay-harshil").success, true);
    assert.equal(routeIdSchema.safeParse("../etc/passwd").success, false);

    const withPrefs = profilePutSchema.safeParse({
      name: "Rohan",
      preferences: {
        targetRoles: ["backend", "backend"],
        preferredStage: "early",
        workMode: "Bengaluru",
        preferredTone: "warm",
      },
    });
    assert.equal(withPrefs.success, true);
    if (withPrefs.success) {
      assert.deepEqual(withPrefs.data.preferences?.targetRoles, ["backend"]);
      assert.equal(withPrefs.data.preferences?.preferredTone, "warm");
    }

    assert.equal(
      matchesPreviewSchema.safeParse({
        facts: [{ kind: "skill", value: "TypeScript" }],
        targetSectors: ["Fintech"],
        preferredStage: "early",
        workMode: "Remote",
      }).success,
      true
    );
  });
});
