import assert from "node:assert/strict";
import { extractFromAnswers, extractFromText } from "../lib/extract";
import {
  SAMPLE_ANSWERS,
  SAMPLE_CV_TEXT,
  SAMPLE_PROFILE_EMAIL,
  SAMPLE_PROFILE_NAME,
} from "../lib/sample-cv";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3000";

class CookieJar {
  private cookies = new Map<string, string>();

  ingest(response: Response) {
    const getSetCookie = (
      response.headers as unknown as { getSetCookie?: () => string[] }
    ).getSetCookie;
    const rawCookies =
      typeof getSetCookie === "function"
        ? getSetCookie.call(response.headers)
        : response.headers.get("set-cookie")
          ? [response.headers.get("set-cookie")!]
          : [];

    for (const header of rawCookies) {
      const pair = header.split(";")[0]?.trim();
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!value) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

async function fetchWithJar(
  jar: CookieJar,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) {
    headers.set("cookie", cookieHeader);
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers,
    redirect: init.redirect ?? "manual",
  });
  jar.ingest(res);
  return res;
}

async function signInDevUser(email: string): Promise<CookieJar> {
  const jar = new CookieJar();
  const csrfRes = await fetchWithJar(jar, "/api/auth/csrf");
  assert.equal(csrfRes.status, 200, "GET /api/auth/csrf must return 200");
  const csrfJson = (await csrfRes.json()) as { csrfToken?: string };
  assert.ok(csrfJson.csrfToken, "csrfToken must be present");

  const body = new URLSearchParams({
    csrfToken: csrfJson.csrfToken,
    email,
    callbackUrl: "/matches",
    json: "true",
  });

  const loginRes = await fetchWithJar(jar, "/api/auth/callback/dev-credentials", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  assert.ok(
    loginRes.status === 200 || loginRes.status === 302,
    `Dev login failed with status ${loginRes.status}`
  );
  return jar;
}

async function main() {
  const anonJar = new CookieJar();

  // 1. Signed-out landing page "/"
  const landingRes = await fetchWithJar(anonJar, "/");
  assert.equal(landingRes.status, 200, "GET / must return 200");
  const landingHtml = await landingRes.text();
  assert.ok(
    landingHtml.includes("continue with Google"),
    'Landing HTML must include "continue with Google"'
  );
  assert.ok(
    landingHtml.includes("continue with GitHub"),
    'Landing HTML must include "continue with GitHub"'
  );
  assert.ok(landingHtml.includes("Overlap"), "Landing HTML must include Overlap");
  assert.ok(
    landingHtml.includes("https://github.com/hardikguptaofficialgit/overlap"),
    "Landing HTML must include GitHub repo link"
  );
  assert.ok(
    landingHtml.includes('href="/privacy"') &&
      landingHtml.includes('href="/terms"'),
    "Landing HTML must include LegalLinks (/privacy and /terms)"
  );
  assert.equal(
    landingHtml.includes('aria-label="Primary"'),
    false,
    "Landing page must not show primary app nav"
  );
  assert.equal(
    landingHtml.includes('aria-label="Mobile primary"'),
    false,
    "Landing page must not show mobile app nav"
  );

  // 2. Signed-out protected routes redirect
  for (const path of ["/matches", "/emails", "/track", "/companies"]) {
    const res = await fetchWithJar(anonJar, path);
    assert.equal(
      res.status,
      307,
      `Signed-out GET ${path} must redirect (307), got ${res.status}`
    );
    const location = res.headers.get("location") ?? "";
    assert.ok(
      location.includes("/sign-in"),
      `Signed-out ${path} redirect location must target /sign-in, got ${location}`
    );
  }

  // 3. Signed-in flow via dev login
  const email = `smoke-m10b-${Date.now()}@overlap.local`;
  const jar = await signInDevUser(email);

  // Save sample profile so /matches renders full matches list
  const facts = [
    ...extractFromText(SAMPLE_CV_TEXT),
    ...extractFromAnswers(SAMPLE_ANSWERS),
  ];
  const putRes = await fetchWithJar(jar, "/api/profile", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: SAMPLE_PROFILE_NAME,
      email: SAMPLE_PROFILE_EMAIL,
      cvText: SAMPLE_CV_TEXT,
      answers: SAMPLE_ANSWERS,
      facts,
    }),
  });
  assert.equal(putRes.status, 200, "PUT /api/profile must return 200");

  // Signed-in "/" redirects to /matches (307 or PPR streamed redirect)
  const signedInRoot = await fetchWithJar(jar, "/");
  if (signedInRoot.status === 307) {
    const loc = signedInRoot.headers.get("location") ?? "";
    assert.ok(
      loc.includes("/matches") || loc.includes("/start"),
      `Expected redirect to /matches or /start, got ${loc}`
    );
  } else {
    assert.equal(signedInRoot.status, 200);
    const rootHtml = await signedInRoot.text();
    assert.ok(
      rootHtml.includes("/matches") || rootHtml.includes("NEXT_REDIRECT"),
      "Expected streamed redirect to /matches in signed-in / response"
    );
  }

  // Signed-in pages return 200 and show minimal 3-item top nav
  for (const path of ["/matches", "/emails", "/track", "/companies"]) {
    const res = await fetchWithJar(jar, path);
    assert.equal(res.status, 200, `Signed-in GET ${path} must return 200`);
    const html = await res.text();
    const navMatch = html.match(/<nav aria-label="Primary"[\s\S]*?<\/nav>/);
    assert.ok(navMatch, `${path} must render primary top nav`);
    const navHtml = navMatch[0];
    assert.ok(navHtml.includes("Matches"), "Top nav must include Matches");
    assert.ok(navHtml.includes("Drafts"), "Top nav must include Drafts");
    assert.ok(navHtml.includes("Board"), "Top nav must include Board");
    assert.equal(
      navHtml.includes("Companies"),
      false,
      "Top nav must not include Companies (moved to user menu)"
    );
    if (path === "/matches") {
      assert.ok(
        html.includes("Draft email"),
        "/matches must include Draft email primary action"
      );
      assert.ok(
        html.includes("Filters"),
        "/matches must include Filters popover trigger"
      );
    }
  }

  console.log(
    "M10b smoke check passed: landing page, no app nav on /, signed-out redirects, and signed-in routes verified."
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
