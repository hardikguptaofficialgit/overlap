import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { diffWords } from "./diff";

describe("diffWords", () => {
  it("reports no changes for identical strings", () => {
    const res = diffWords("Hi Harshil, quick note.", "Hi Harshil, quick note.");
    assert.equal(res.hasChanges, false);
    assert.equal(res.addedWords, 0);
    assert.equal(res.removedWords, 0);
    assert.deepEqual(res.segments, [
      { type: "equal", text: "Hi Harshil, quick note." },
    ]);
  });

  it("marks word insertions cleanly", () => {
    const res = diffWords(
      "Hi Harshil,\n\nWould you have 10 minutes?",
      "Hi Harshil,\n\nI worked at Google. Would you have 10 minutes?"
    );
    assert.equal(res.hasChanges, true);
    assert.ok(res.addedWords >= 4);
    assert.equal(res.removedWords, 0);
    const addedText = res.segments
      .filter((s) => s.type === "added")
      .map((s) => s.text)
      .join("");
    assert.ok(addedText.includes("I worked at Google."));
  });

  it("marks replacements and deletions accurately", () => {
    const res = diffWords(
      "I build backend APIs in Python.",
      "I ship scalable backend systems in TypeScript."
    );
    assert.equal(res.hasChanges, true);
    assert.ok(res.addedWords > 0);
    assert.ok(res.removedWords > 0);
    const reconstructedAfter = res.segments
      .filter((s) => s.type !== "removed")
      .map((s) => s.text)
      .join("");
    assert.equal(
      reconstructedAfter,
      "I ship scalable backend systems in TypeScript."
    );
  });
});
