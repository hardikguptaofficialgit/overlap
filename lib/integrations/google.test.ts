import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildGoogleAuthUrl,
  CALENDAR_EVENTS_SCOPE,
  completeGoogleOAuthCallback,
  decryptToken,
  disconnectGoogleIntegration,
  encryptToken,
  getAccessToken,
  GMAIL_METADATA_SCOPE,
  GMAIL_SEND_SCOPE,
  GOOGLE_REVOKE_URL,
  GOOGLE_TOKEN_URL,
  IntegrationError,
  signGoogleOAuthState,
  verifyGoogleOAuthState,
} from "./google";
import { createFileStore } from "@/lib/store";

const TEST_SECRET = "super-secret-auth-secret-for-unit-tests";

describe("lib/integrations/google", () => {
  it("signs, verifies, and rejects tampered or expired OAuth state", () => {
    const nowMs = Date.UTC(2026, 11, 11, 10, 0, 0);
    const { state, nonce, exp } = signGoogleOAuthState(
      { userId: "u1", feature: "gmail" },
      { secret: TEST_SECRET, nowMs }
    );
    assert.equal(exp, nowMs + 10 * 60 * 1000);

    const verified = verifyGoogleOAuthState(state, {
      secret: TEST_SECRET,
      nowMs: nowMs + 60_000,
    });
    assert.deepEqual(verified, {
      userId: "u1",
      feature: "gmail",
      nonce,
      exp,
    });

    // Tamper payload
    const [encoded, sig] = state.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ userId: "u2", feature: "gmail", nonce, exp })
    ).toString("base64url");
    assert.equal(
      verifyGoogleOAuthState(`${tamperedPayload}.${sig}`, {
        secret: TEST_SECRET,
        nowMs,
      }),
      null
    );

    // Tamper signature deterministically by flipping a decoded signature byte
    const sigBytes = Buffer.from(sig!, "base64url");
    sigBytes[0] = (sigBytes[0] ?? 0) ^ 0xff;
    const badSig = sigBytes.toString("base64url");
    assert.equal(
      verifyGoogleOAuthState(`${encoded}.${badSig}`, {
        secret: TEST_SECRET,
        nowMs,
      }),
      null
    );

    // Expired state
    assert.equal(
      verifyGoogleOAuthState(state, {
        secret: TEST_SECRET,
        nowMs: exp + 1,
      }),
      null
    );
  });

  it("encrypts and decrypts tokens with AES-256-GCM + HKDF and rejects tampering", () => {
    const token = "ya29.a0AfH6SM-secret-access-token";
    const encrypted = encryptToken(token, TEST_SECRET);
    assert.equal(encrypted.includes(token), false);
    assert.equal(decryptToken(encrypted, TEST_SECRET), token);

    // Wrong secret fails
    assert.throws(() => decryptToken(encrypted, "wrong-secret"));

    // Tampered ciphertext fails
    const parts = encrypted.split(".");
    const cipherBytes = Buffer.from(parts[3]!, "base64url");
    cipherBytes[0] = (cipherBytes[0] ?? 0) ^ 0xff;
    parts[3] = cipherBytes.toString("base64url");
    assert.throws(() => decryptToken(parts.join("."), TEST_SECRET));
  });

  it("builds incremental consent auth URLs per feature", () => {
    const gmailUrl = new URL(
      buildGoogleAuthUrl({
        origin: "https://overlap.app",
        feature: "gmail",
        state: "state-1",
        loginHint: "user@example.com",
        clientId: "cid-1",
      })
    );
    assert.equal(gmailUrl.searchParams.get("client_id"), "cid-1");
    assert.equal(
      gmailUrl.searchParams.get("redirect_uri"),
      "https://overlap.app/api/integrations/google/callback"
    );
    assert.equal(gmailUrl.searchParams.get("access_type"), "offline");
    assert.equal(gmailUrl.searchParams.get("prompt"), "consent");
    assert.equal(gmailUrl.searchParams.get("include_granted_scopes"), "true");
    assert.equal(gmailUrl.searchParams.get("login_hint"), "user@example.com");
    const gmailScopes = gmailUrl.searchParams.get("scope")?.split(" ") ?? [];
    assert.ok(gmailScopes.includes(GMAIL_SEND_SCOPE));
    assert.ok(gmailScopes.includes(GMAIL_METADATA_SCOPE));

    const calUrl = new URL(
      buildGoogleAuthUrl({
        origin: "http://localhost:3000",
        feature: "calendar",
        state: "state-2",
        clientId: "cid-1",
      })
    );
    const calScopes = calUrl.searchParams.get("scope")?.split(" ") ?? [];
    assert.ok(calScopes.includes(CALENDAR_EVENTS_SCOPE));
  });

  it("completes callback, refreshes token <60s left, and marks revoked on invalid_grant / 401", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-google-test-"));
    try {
      const store = createFileStore(tmpDir);
      const userId = "user-google-1";
      const nowMs = Date.UTC(2026, 11, 11, 12, 0, 0);

      const idTokenPayload = Buffer.from(
        JSON.stringify({ email: "Founder@gmail.com", email_verified: true })
      ).toString("base64url");
      const fakeIdToken = `hdr.${idTokenPayload}.sig`;

      // Missing required scope -> scope_missing
      const badScopeRes = await completeGoogleOAuthCallback({
        store,
        userId,
        code: "code-1",
        origin: "http://localhost:3000",
        feature: "gmail",
        clientId: "cid",
        clientSecret: "csec",
        authSecret: TEST_SECRET,
        nowMs,
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              access_token: "acc-0",
              scope: `openid email ${GMAIL_METADATA_SCOPE}`,
              id_token: fakeIdToken,
            }),
            { status: 200 }
          ),
      });
      assert.deepEqual(badScopeRes, { ok: false, errorCode: "scope_missing" });

      // Complete callback with all Gmail scopes
      const okRes = await completeGoogleOAuthCallback({
        store,
        userId,
        code: "code-2",
        origin: "http://localhost:3000",
        feature: "gmail",
        clientId: "cid",
        clientSecret: "csec",
        authSecret: TEST_SECRET,
        nowMs,
        fetchFn: async (input) => {
          assert.equal(String(input), GOOGLE_TOKEN_URL);
          return new Response(
            JSON.stringify({
              access_token: "acc-1",
              refresh_token: "ref-1",
              expires_in: 3600,
              scope: `openid email ${GMAIL_SEND_SCOPE} ${GMAIL_METADATA_SCOPE}`,
              id_token: fakeIdToken,
            }),
            { status: 200 }
          );
        },
      });
      assert.equal(okRes.ok, true);
      if (okRes.ok) {
        assert.equal(okRes.googleEmail, "founder@gmail.com");
      }

      // Token still valid (>60s left) -> returns cached without network call
      const cachedTok = await getAccessToken(userId, GMAIL_SEND_SCOPE, {
        store,
        authSecret: TEST_SECRET,
        nowMs: nowMs + 3500 * 1000,
        fetchFn: async () => {
          throw new Error("Should not refresh when >=60s remain");
        },
      });
      assert.equal(cachedTok, "acc-1");

      // <60s left -> refreshes via token endpoint
      const refreshedTok = await getAccessToken(userId, GMAIL_SEND_SCOPE, {
        store,
        clientId: "cid",
        clientSecret: "csec",
        authSecret: TEST_SECRET,
        nowMs: nowMs + 3550 * 1000,
        fetchFn: async (input) => {
          assert.equal(String(input), GOOGLE_TOKEN_URL);
          return new Response(
            JSON.stringify({
              access_token: "acc-2",
              expires_in: 3600,
            }),
            { status: 200 }
          );
        },
      });
      assert.equal(refreshedTok, "acc-2");

      // invalid_grant -> marks integration revoked & throws IntegrationError("reconnect_required")
      await assert.rejects(
        () =>
          getAccessToken(userId, GMAIL_SEND_SCOPE, {
            store,
            clientId: "cid",
            clientSecret: "csec",
            authSecret: TEST_SECRET,
            nowMs: nowMs + 10_000 * 1000,
            fetchFn: async () =>
              new Response(JSON.stringify({ error: "invalid_grant" }), {
                status: 400,
              }),
          }),
        (err: unknown) =>
          err instanceof IntegrationError && err.code === "reconnect_required"
      );

      const revokedRecord = await store.getIntegration(userId, "google");
      assert.equal(revokedRecord?.status, "revoked");

      // Subsequent call when already revoked immediately throws reconnect_required
      await assert.rejects(
        () =>
          getAccessToken(userId, GMAIL_SEND_SCOPE, {
            store,
            authSecret: TEST_SECRET,
          }),
        (err: unknown) =>
          err instanceof IntegrationError && err.code === "reconnect_required"
      );

      // Disconnect revokes at Google and deletes stored integration
      let revokeCalled = false;
      const dis = await disconnectGoogleIntegration(userId, {
        store,
        authSecret: TEST_SECRET,
        fetchFn: async (input) => {
          assert.equal(String(input), GOOGLE_REVOKE_URL);
          revokeCalled = true;
          return new Response("", { status: 200 });
        },
      });
      assert.equal(revokeCalled, true);
      assert.equal(dis.disconnected, true);
      assert.equal(await store.getIntegration(userId, "google"), null);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
