import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import {
  decideProxyAction,
  isPublicPath,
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
      "/api/auth/providers",
      "/api/auth/callback/google",
      "/_next/static/chunks/main.js",
      "/favicon.ico",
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
});
