import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isTypingInputTarget,
  parseTriageIds,
  resolveTriageKeyAction,
} from "./triage";

describe("lib/draft/triage", () => {
  it("resolves J/K/E/S/C keys case-insensitively and ignores modifiers", () => {
    assert.deepEqual(resolveTriageKeyAction({ key: "j" }), { type: "next" });
    assert.deepEqual(resolveTriageKeyAction({ key: "J" }), { type: "next" });
    assert.deepEqual(resolveTriageKeyAction({ key: "k" }), { type: "prev" });
    assert.deepEqual(resolveTriageKeyAction({ key: "e" }), { type: "edit" });
    assert.deepEqual(resolveTriageKeyAction({ key: "s" }), { type: "send" });
    assert.deepEqual(resolveTriageKeyAction({ key: "c" }), { type: "copy" });
    assert.equal(resolveTriageKeyAction({ key: "c", metaKey: true }), null);
    assert.equal(resolveTriageKeyAction({ key: "s", ctrlKey: true }), null);
    assert.equal(resolveTriageKeyAction({ key: "j", altKey: true }), null);
  });

  it("ignores hotkeys while typing in inputs and restricts keys when confirm dialog is open", () => {
    assert.equal(resolveTriageKeyAction({ key: "j", isTyping: true }), null);
    assert.equal(resolveTriageKeyAction({ key: "s", isTyping: true }), null);

    assert.equal(resolveTriageKeyAction({ key: "j", dialogOpen: true }), null);
    assert.deepEqual(
      resolveTriageKeyAction({ key: "Escape", dialogOpen: true }),
      { type: "close_dialog" }
    );

    assert.equal(isTypingInputTarget({ tagName: "INPUT" }), true);
    assert.equal(isTypingInputTarget({ tagName: "TEXTAREA" }), true);
    assert.equal(isTypingInputTarget({ tagName: "SELECT" }), true);
    assert.equal(isTypingInputTarget({ isContentEditable: true }), true);
    assert.equal(isTypingInputTarget({ tagName: "BUTTON" }), false);
  });

  it("parses and deduplicates triage ids safely", () => {
    const ids = parseTriageIds(
      "draft-1, draft-2, draft-1, bad id!, draft-3",
      (id) => /^[a-z0-9-]+$/i.test(id)
    );
    assert.deepEqual(ids, ["draft-1", "draft-2", "draft-3"]);
  });
});
