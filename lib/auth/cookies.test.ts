import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encode } from "next-auth/jwt";
import {
  decodeSessionUserFromCookies,
  getCookieClearOptions,
  getSessionCookieNamesToClear,
  hasSessionCookie,
  isSessionCookieName,
  reassembleSessionCookie,
  serializeClearedCookieHeader,
} from "./cookies";

describe("auth session cookie helpers", () => {
  it("recognizes secure, non-secure, and chunked session cookie names", () => {
    for (const name of [
      "authjs.session-token",
      "__Secure-authjs.session-token",
      "authjs.session-token.0",
      "authjs.session-token.1",
      "__Secure-authjs.session-token.0",
      "__Secure-authjs.session-token.12",
      "next-auth.session-token",
      "__Secure-next-auth.session-token.0",
    ]) {
      assert.equal(isSessionCookieName(name), true, `Expected ${name} to match`);
    }

    for (const name of [
      "authjs.callback-url",
      "__Secure-authjs.callback-url",
      "__Host-authjs.csrf-token",
      "authjs.session-token.foo",
      "other-cookie",
    ]) {
      assert.equal(
        isSessionCookieName(name),
        false,
        `Expected ${name} not to match`
      );
    }

    assert.equal(
      hasSessionCookie([{ name: "__Secure-authjs.session-token", value: "" }]),
      false
    );
    assert.equal(
      hasSessionCookie([
        { name: "__Secure-authjs.session-token.0", value: "chunk0" },
      ]),
      true
    );
  });

  it("lists both secure and non-secure session cookies and chunked variants to clear", () => {
    const list = getSessionCookieNamesToClear([
      "__Secure-authjs.session-token.4",
      "unrelated-cookie",
    ]);

    assert.ok(list.includes("authjs.session-token"));
    assert.ok(list.includes("authjs.session-token.0"));
    assert.ok(list.includes("authjs.session-token.1"));
    assert.ok(list.includes("__Secure-authjs.session-token"));
    assert.ok(list.includes("__Secure-authjs.session-token.0"));
    assert.ok(list.includes("__Secure-authjs.session-token.1"));
    assert.ok(list.includes("__Secure-authjs.session-token.4"));
    assert.equal(list.includes("unrelated-cookie"), false);
  });

  it("produces secure-aware expiration options and Set-Cookie headers", () => {
    const secureOpts = getCookieClearOptions("__Secure-authjs.session-token");
    assert.equal(secureOpts.secure, true);
    assert.equal(secureOpts.maxAge, 0);
    assert.equal(secureOpts.path, "/");

    const plainOpts = getCookieClearOptions("authjs.session-token");
    assert.equal(plainOpts.secure, false);
    assert.equal(plainOpts.maxAge, 0);

    const secureHeader = serializeClearedCookieHeader(
      "__Secure-authjs.session-token"
    );
    assert.ok(secureHeader.includes("__Secure-authjs.session-token=;"));
    assert.ok(secureHeader.includes("Max-Age=0"));
    assert.ok(secureHeader.includes("Secure"));

    const plainHeader = serializeClearedCookieHeader("authjs.session-token");
    assert.ok(plainHeader.includes("authjs.session-token=;"));
    assert.ok(plainHeader.includes("Max-Age=0"));
    assert.equal(plainHeader.includes("Secure"), false);
  });

  it("reassembles chunked cookies in numeric order", () => {
    const joined = reassembleSessionCookie(
      [
        { name: "__Secure-authjs.session-token.2", value: "ccc" },
        { name: "__Secure-authjs.session-token.0", value: "aaa" },
        { name: "__Secure-authjs.session-token.1", value: "bbb" },
      ],
      "__Secure-authjs.session-token"
    );
    assert.equal(joined, "aaabbbccc");
  });

  it("decodes valid secure, non-secure, and chunked JWTs and rejects garbage", async () => {
    const secret = "testsecret";
    const secureJwt = await encode({
      token: { sub: "u1", userId: "u1", email: "a@b.c", name: "Alice" },
      secret,
      salt: "__Secure-authjs.session-token",
    });
    const plainJwt = await encode({
      token: { sub: "u2", userId: "u2", email: "b@b.c", name: "Bob" },
      secret,
      salt: "authjs.session-token",
    });

    const secureUser = await decodeSessionUserFromCookies(
      [{ name: "__Secure-authjs.session-token", value: secureJwt }],
      secret
    );
    assert.deepEqual(secureUser, {
      id: "u1",
      email: "a@b.c",
      name: "Alice",
      image: null,
    });

    const plainUser = await decodeSessionUserFromCookies(
      [{ name: "authjs.session-token", value: plainJwt }],
      secret
    );
    assert.deepEqual(plainUser, {
      id: "u2",
      email: "b@b.c",
      name: "Bob",
      image: null,
    });

    const mid = Math.floor(secureJwt.length / 2);
    const chunkedUser = await decodeSessionUserFromCookies(
      [
        {
          name: "__Secure-authjs.session-token.0",
          value: secureJwt.slice(0, mid),
        },
        {
          name: "__Secure-authjs.session-token.1",
          value: secureJwt.slice(mid),
        },
      ],
      secret
    );
    assert.equal(chunkedUser?.id, "u1");

    const garbageUser = await decodeSessionUserFromCookies(
      [{ name: "__Secure-authjs.session-token", value: "garbage.jwt.token" }],
      secret
    );
    assert.equal(garbageUser, null);

    const noSecretUser = await decodeSessionUserFromCookies(
      [{ name: "__Secure-authjs.session-token", value: secureJwt }],
      ""
    );
    assert.equal(noSecretUser, null);
  });
});
