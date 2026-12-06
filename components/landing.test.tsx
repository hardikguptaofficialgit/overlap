import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LegalLinks } from "./legal-links";
import { OAuthButtons } from "./oauth-buttons";
import { ThemeToggle } from "./theme-toggle";

describe("landing shared components", () => {
  it("renders continue with Google and continue with GitHub with /matches callback", () => {
    const html = renderToStaticMarkup(
      <OAuthButtons callbackUrl="/matches" layout="row" />
    );
    assert.ok(html.includes("continue with Google"));
    assert.ok(html.includes("continue with GitHub"));
    assert.ok(html.includes('name="provider" value="google"'));
    assert.ok(html.includes('name="provider" value="github"'));
    assert.ok(html.includes('name="callbackUrl" value="/matches"'));
    assert.ok(html.includes('aria-live="polite"'));
    assert.ok(html.includes('aria-busy="false"'));
  });

  it("renders accessible ThemeToggle for landing header", () => {
    const html = renderToStaticMarkup(<ThemeToggle />);
    assert.ok(html.includes('aria-label="Switch to dark mode"'));
  });

  it("respects provider visibility flags for sign-in page reuse", () => {
    const googleOnly = renderToStaticMarkup(
      <OAuthButtons showGoogle={true} showGitHub={false} />
    );
    assert.ok(googleOnly.includes("continue with Google"));
    assert.equal(googleOnly.includes("continue with GitHub"), false);
  });

  it("renders Privacy and Terms links in LegalLinks", () => {
    const html = renderToStaticMarkup(<LegalLinks />);
    assert.ok(html.includes('href="/privacy"'));
    assert.ok(html.includes('href="/terms"'));
  });
});
