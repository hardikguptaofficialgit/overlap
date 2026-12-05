import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createFileAuthAdapter, getAuthAdapter } from "./adapter";

describe("createFileAuthAdapter", () => {
  let tmpDir: string;

  before(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-auth-test-"));
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("supports all 14 Auth.js Adapter methods", async () => {
    const adapter = createFileAuthAdapter(tmpDir);

    const createdUser = await adapter.createUser!({
      id: "user-1",
      email: "Rohan@Example.com",
      name: "Rohan",
      emailVerified: new Date("2026-01-01T00:00:00.000Z"),
      image: "https://example.com/avatar.png",
    });
    assert.equal(createdUser.id, "user-1");

    const fetchedById = await adapter.getUser!("user-1");
    assert.equal(fetchedById?.email, "Rohan@Example.com");
    assert.ok(fetchedById?.emailVerified instanceof Date);

    const fetchedByEmail = await adapter.getUserByEmail!("rohan@example.com");
    assert.equal(fetchedByEmail?.id, "user-1");

    const updatedUser = await adapter.updateUser!({
      id: "user-1",
      name: "Rohan Kulkarni",
    });
    assert.equal(updatedUser.name, "Rohan Kulkarni");

    await adapter.linkAccount!({
      userId: "user-1",
      type: "oauth",
      provider: "github",
      providerAccountId: "gh-123",
      access_token: "token-abc",
    });
    const byAccount = await adapter.getUserByAccount!({
      provider: "github",
      providerAccountId: "gh-123",
    });
    assert.equal(byAccount?.id, "user-1");

    const expires = new Date(Date.now() + 3600_000);
    const createdSession = await adapter.createSession!({
      sessionToken: "sess-1",
      userId: "user-1",
      expires,
    });
    assert.equal(createdSession.sessionToken, "sess-1");

    const sessionAndUser = await adapter.getSessionAndUser!("sess-1");
    assert.equal(sessionAndUser?.user.id, "user-1");
    assert.ok(sessionAndUser?.session.expires instanceof Date);

    const newExpires = new Date(Date.now() + 7200_000);
    const updatedSession = await adapter.updateSession!({
      sessionToken: "sess-1",
      expires: newExpires,
    });
    assert.equal(updatedSession?.expires.getTime(), newExpires.getTime());

    await adapter.createVerificationToken!({
      identifier: "rohan@example.com",
      token: "verify-xyz",
      expires,
    });
    const usedToken = await adapter.useVerificationToken!({
      identifier: "rohan@example.com",
      token: "verify-xyz",
    });
    assert.equal(usedToken?.token, "verify-xyz");
    assert.ok(usedToken?.expires instanceof Date);
    const reusedToken = await adapter.useVerificationToken!({
      identifier: "rohan@example.com",
      token: "verify-xyz",
    });
    assert.equal(reusedToken, null);

    await adapter.unlinkAccount!({
      provider: "github",
      providerAccountId: "gh-123",
    });
    assert.equal(
      await adapter.getUserByAccount!({
        provider: "github",
        providerAccountId: "gh-123",
      }),
      null
    );

    await adapter.deleteSession!("sess-1");
    assert.equal(await adapter.getSessionAndUser!("sess-1"), null);

    await adapter.linkAccount!({
      userId: "user-1",
      type: "oauth",
      provider: "google",
      providerAccountId: "g-999",
    });
    await adapter.createSession!({
      sessionToken: "sess-2",
      userId: "user-1",
      expires,
    });

    await adapter.deleteUser!("user-1");
    assert.equal(await adapter.getUser!("user-1"), null);
    assert.equal(await adapter.getSessionAndUser!("sess-2"), null);
    assert.equal(
      await adapter.getUserByAccount!({
        provider: "google",
        providerAccountId: "g-999",
      }),
      null
    );
  });

  it("provides a working factory when DATABASE_URL is unset", () => {
    const adapter = getAuthAdapter();
    assert.equal(typeof adapter.createUser, "function");
    assert.equal(typeof adapter.getUserByAccount, "function");
  });
});
