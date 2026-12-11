import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { isProfileCompleted } from "@/lib/profile/completion";
import { createFileStore } from "@/lib/store";
import {
  MAX_SNIPPETS,
  SNIPPET_LABEL_MAX,
  SNIPPET_TEXT_MAX,
  addSnippetToList,
  deleteSnippetFromList,
  updateSnippetInList,
} from "./snippets";
import { getUserSnippets, saveUserSnippets } from "./snippets-store";

describe("lib/snippets", () => {
  it("enforces label <=40 chars, text <=500 chars, and max 20 snippets", () => {
    const longLabel = addSnippetToList([], {
      label: "a".repeat(SNIPPET_LABEL_MAX + 1),
      text: "Hello",
    });
    assert.equal(longLabel.ok, false);

    const longText = addSnippetToList([], {
      label: "Intro",
      text: "b".repeat(SNIPPET_TEXT_MAX + 1),
    });
    assert.equal(longText.ok, false);

    let list = [] as ReturnType<typeof addSnippetToList> extends infer R
      ? R extends { ok: true; snippets: infer S }
        ? S
        : never
      : never;

    for (let i = 0; i < MAX_SNIPPETS; i += 1) {
      const added = addSnippetToList(
        list,
        { label: `Snippet ${i + 1}`, text: `Body ${i + 1}` },
        { id: `s-${i + 1}`, nowIso: "2026-12-12T00:00:00.000Z" }
      );
      assert.equal(added.ok, true);
      if (added.ok) {
        list = added.snippets;
      }
    }
    assert.equal(list.length, MAX_SNIPPETS);

    const overLimit = addSnippetToList(list, {
      label: "Snippet 21",
      text: "Too many",
    });
    assert.equal(overLimit.ok, false);
    if (!overLimit.ok) {
      assert.equal(overLimit.code, "SNIPPET_LIMIT_REACHED");
    }

    const updated = updateSnippetInList(list, "s-1", {
      label: "Updated",
      text: "Updated body",
    });
    assert.equal(updated.ok, true);
    if (updated.ok) {
      assert.equal(updated.snippet.label, "Updated");
      assert.equal(updated.snippets[0]?.text, "Updated body");
    }

    const deleted = deleteSnippetFromList(list, "s-1");
    assert.equal(deleted.ok, true);
    if (deleted.ok) {
      assert.equal(deleted.snippets.length, MAX_SNIPPETS - 1);
    }
  });

  it("persists snippets in profile JSON without marking an unboarded stub completed", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-snippets-"));
    try {
      const store = createFileStore(tmpDir);
      const userId = "user-snip-1";

      assert.deepEqual(await getUserSnippets(userId, store), []);

      await saveUserSnippets(
        userId,
        [
          {
            id: "snip-1",
            label: "Portfolio",
            text: "GitHub: https://github.com/example",
            updatedAt: "2026-12-12T00:00:00.000Z",
          },
        ],
        store
      );

      const loaded = await getUserSnippets(userId, store);
      assert.equal(loaded.length, 1);
      assert.equal(loaded[0]?.label, "Portfolio");

      const profile = await store.getProfile(userId);
      assert.equal(isProfileCompleted(profile), false);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
