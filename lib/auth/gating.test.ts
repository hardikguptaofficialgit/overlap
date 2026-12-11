import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encode } from "next-auth/jwt";
import { NextRequest } from "next/server";
import { SIGN_OUT_REDIRECT_TO } from "./callback";
import {
  decideProxyAction,
  isPublicPath,
  isServerActionRequest,
  isSignInAliasPath,
} from "./gating";
import { proxy } from "@/proxy";

describe("auth gating rules", () => {
  it("allows public pages, legal pages, auth API, and static assets", () => {
    for (const path of [
      "/",
      "/sign-in",
      "/privacy",
      "/terms",
      "/docs/mcp",
      "/api/mcp",
      "/api/auth/providers",
      "/api/auth/callback/google",
      "/api/t/o/random-32-byte-token",
      "/_next/static/chunks/main.js",
      "/favicon.ico",
      "/icon.png",
      "/apple-icon.png",
      "/logo.webp",
      "/logo-64.webp",
      "/cards/card-cv.webp",
    ]) {
      assert.equal(isPublicPath(path), true, `Expected ${path} to be public`);
      assert.deepEqual(
        decideProxyAction({ pathname: path, isAuthenticated: false }),
        { action: "next" }
      );
    }
  });

  it("detects /signin alias and preserves query string on redirect", () => {
    assert.equal(isSignInAliasPath("/signin"), true);
    assert.equal(isSignInAliasPath("/sign-in"), false);
    assert.deepEqual(
      decideProxyAction({
        pathname: "/signin",
        search: "?error=AccessDenied",
        isAuthenticated: false,
      }),
      { action: "redirect", location: "/sign-in?error=AccessDenied" }
    );
  });

  it("enforces default-deny on app pages and APIs when signed out", () => {
    for (const page of [
      "/today",
      "/start",
      "/matches",
      "/companies",
      "/companies/razorpay",
      "/people",
      "/people/harshil-mathur",
      "/background",
      "/emails",
      "/emails/draft-1",
      "/track",
      "/brand-new-route",
    ]) {
      assert.equal(isPublicPath(page), false);
      const decision = decideProxyAction({
        pathname: page,
        search: "?stage=Seed",
        isAuthenticated: false,
      });
      assert.equal(decision.action, "redirect");
      if (decision.action === "redirect") {
        assert.equal(
          decision.location,
          `/sign-in?callbackUrl=${encodeURIComponent(`${page}?stage=Seed`)}`
        );
      }
    }

    for (const apiPath of [
      "/api/matches",
      "/api/profile",
      "/api/drafts",
      "/api/track",
      "/api/settings",
      "/api/dnc",
      "/api/t/o/",
      "/api/any-new-endpoint",
    ]) {
      assert.deepEqual(
        decideProxyAction({ pathname: apiPath, isAuthenticated: false }),
        { action: "unauthorized" }
      );
    }
  });

  it("allows protected routes when authenticated", () => {
    assert.deepEqual(
      decideProxyAction({ pathname: "/matches", isAuthenticated: true }),
      { action: "next" }
    );
    assert.deepEqual(
      decideProxyAction({ pathname: "/api/matches", isAuthenticated: true }),
      { action: "next" }
    );
  });

  it("proxy() enforces public allowlist, /signin alias, page redirect, and API 401", async () => {
    const fakeEvent = {
      waitUntil: () => undefined,
    } as unknown as Parameters<typeof proxy>[1];

    const publicRes = await proxy(
      new NextRequest("http://localhost:3000/privacy"),
      fakeEvent
    );
    assert.ok(publicRes);
    assert.equal(publicRes.status, 200);

    const aliasRes = await proxy(
      new NextRequest("http://localhost:3000/signin?error=AccessDenied"),
      fakeEvent
    );
    assert.ok(aliasRes);
    assert.equal(aliasRes.status, 307);
    const aliasLoc = new URL(aliasRes.headers.get("location") ?? "");
    assert.equal(`${aliasLoc.pathname}${aliasLoc.search}`, "/sign-in?error=AccessDenied");

    const pageRes = await proxy(
      new NextRequest("http://localhost:3000/matches?hiring=1"),
      fakeEvent
    );
    assert.ok(pageRes);
    assert.equal(pageRes.status, 307);
    const pageLoc = new URL(pageRes.headers.get("location") ?? "");
    assert.equal(
      `${pageLoc.pathname}${pageLoc.search}`,
      "/sign-in?callbackUrl=%2Fmatches%3Fhiring%3D1"
    );

    const apiRes = await proxy(
      new NextRequest("http://localhost:3000/api/matches"),
      fakeEvent
    );
    assert.ok(apiRes);
    assert.equal(apiRes.status, 401);
    const body = (await apiRes.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "UNAUTHORIZED");
  });

  it("never intercepts server-action POSTs or /api/auth/signout and sets sign-out target to '/'", async () => {
    assert.equal(SIGN_OUT_REDIRECT_TO, "/");
    assert.equal(isPublicPath("/"), true);
    assert.equal(isPublicPath("/api/auth/signout"), true);
    assert.equal(isServerActionRequest("POST", true), true);
    assert.equal(isServerActionRequest("POST", false), false);

    assert.deepEqual(
      decideProxyAction({
        pathname: "/matches",
        method: "POST",
        isServerAction: true,
        isAuthenticated: false,
      }),
      { action: "next" }
    );

    assert.deepEqual(
      decideProxyAction({
        pathname: "/api/auth/signout",
        method: "POST",
        isAuthenticated: false,
      }),
      { action: "next" }
    );

    const fakeEvent = {
      waitUntil: () => undefined,
    } as unknown as Parameters<typeof proxy>[1];

    const actionRes = await proxy(
      new NextRequest("http://localhost:3000/matches", {
        method: "POST",
        headers: { "next-action": "abc123" },
      }),
      fakeEvent
    );
    assert.equal(actionRes?.status, 200);

    const signOutRouteRes = await proxy(
      new NextRequest("http://localhost:3000/api/auth/signout", {
        method: "POST",
      }),
      fakeEvent
    );
    assert.equal(signOutRouteRes?.status, 200);
  });

  it("redirects signed-in '/' and '/sign-in' requests cleanly and ignores garbage cookies", async () => {
    const prevSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "testsecret";
    const fakeEvent = {
      waitUntil: () => undefined,
    } as unknown as Parameters<typeof proxy>[1];

    try {
      const secureToken = await encode({
        token: { sub: "u1", userId: "u1", email: "a@b.c", name: "A" },
        secret: "testsecret",
        salt: "__Secure-authjs.session-token",
      });

      const landingSignedIn = await proxy(
        new NextRequest("https://localhost:3000/", {
          headers: {
            cookie: `__Secure-authjs.session-token=${secureToken}`,
          },
        }),
        fakeEvent
      );
      assert.equal(landingSignedIn?.status, 307);
      const landingDest = new URL(
        landingSignedIn?.headers.get("location") ?? ""
      ).pathname;
      assert.ok(landingDest === "/start" || landingDest === "/matches");

      const signInSignedIn = await proxy(
        new NextRequest("https://localhost:3000/sign-in", {
          headers: {
            cookie: `__Secure-authjs.session-token=${secureToken}`,
          },
        }),
        fakeEvent
      );
      assert.equal(signInSignedIn?.status, 307);

      const garbageLanding = await proxy(
        new NextRequest("https://localhost:3000/", {
          headers: {
            cookie: "__Secure-authjs.session-token=garbage.jwt.value",
          },
        }),
        fakeEvent
      );
      assert.equal(garbageLanding?.status, 200);
    } finally {
      if (prevSecret === undefined) {
        delete process.env.AUTH_SECRET;
      } else {
        process.env.AUTH_SECRET = prevSecret;
      }
    }
  });
});
