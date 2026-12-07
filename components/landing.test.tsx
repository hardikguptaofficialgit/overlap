import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FeaturesSection, HowItWorksSection } from "./landing-cards";
import { LandingNav, landingNavReducer } from "./landing-nav";
import { LegalLinks } from "./legal-links";
import { LogoMark } from "./logo-mark";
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

  it("renders LandingNav with section links, Sign in CTA, and closed mobile menu", () => {
    const html = renderToStaticMarkup(<LandingNav />);
    assert.ok(html.includes('href="#how-it-works"'));
    assert.ok(html.includes("How it works"));
    assert.ok(html.includes('href="#features"'));
    assert.ok(html.includes("Features"));
    assert.ok(html.includes('href="#privacy"'));
    assert.ok(html.includes("Privacy"));
    assert.ok(html.includes('href="/sign-in"'));
    assert.ok(html.includes("Sign in"));
    assert.ok(html.includes('aria-label="open menu"'));
    assert.ok(html.includes('aria-expanded="false"'));
    assert.ok(html.includes('aria-controls="landing-mobile-menu"'));
    assert.equal(html.includes('id="landing-mobile-menu"'), false);
  });

  it("renders LandingNav mobile dropdown sheet when open", () => {
    const html = renderToStaticMarkup(<LandingNav defaultOpen />);
    assert.ok(html.includes('aria-label="close menu"'));
    assert.ok(html.includes('aria-expanded="true"'));
    assert.ok(html.includes('id="landing-mobile-menu"'));
    assert.ok(html.includes("Theme"));
    assert.ok(html.includes('href="/sign-in"'));
  });

  it("toggles and closes LandingNav state on toggle, Escape, and link click", () => {
    const opened = landingNavReducer(false, { type: "toggle" });
    assert.equal(opened, true);

    const toggledClosed = landingNavReducer(opened, { type: "toggle" });
    assert.equal(toggledClosed, false);

    const closedOnEsc = landingNavReducer(true, { type: "escape" });
    assert.equal(closedOnEsc, false);

    const closedOnLink = landingNavReducer(true, { type: "linkClick" });
    assert.equal(closedOnLink, false);
  });

  it("renders clay LogoMark image and uses it in LandingNav", () => {
    const logoHtml = renderToStaticMarkup(<LogoMark size={36} />);
    assert.ok(logoHtml.includes("<img"));
    assert.ok(
      logoHtml.includes("logo-64.webp") || logoHtml.includes("logo.webp")
    );
    assert.ok(logoHtml.includes('alt=""'));
    assert.ok(logoHtml.includes('aria-hidden="true"'));

    const navHtml = renderToStaticMarkup(<LandingNav />);
    assert.ok(
      navHtml.includes("logo-64.webp") || navHtml.includes("logo.webp")
    );
    assert.ok(navHtml.includes("Overlap"));
    assert.equal(navHtml.includes("clay-chip-sage"), false);
  });

  it("renders all 7 landing card illustrations on light pastel tiles", () => {
    const html = renderToStaticMarkup(
      <>
        <HowItWorksSection />
        <FeaturesSection />
      </>
    );

    for (const file of [
      "card-cv.webp",
      "card-matches.webp",
      "card-send.webp",
      "card-grounded.webp",
      "card-drafts.webp",
      "card-confidence.webp",
      "card-board.webp",
    ]) {
      assert.ok(html.includes(file), `Expected ${file} in landing cards`);
    }

    assert.ok(html.includes('alt=""'));
    assert.ok(html.includes("clay-tile-sage"));
    assert.ok(html.includes("clay-tile-lilac"));
    assert.ok(html.includes("clay-tile-sky"));
    assert.ok(html.includes("clay-tile-butter"));
  });
});
