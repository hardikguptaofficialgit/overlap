import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LINKING_ERROR_REDIRECT,
  evaluateOAuthSignIn,
  pickVerifiedGitHubEmail,
} from "./linking";

describe("pickVerifiedGitHubEmail", () => {
  it("picks primary verified email from GitHub /user/emails list", () => {
    const picked = pickVerifiedGitHubEmail([
      { email: "alt@example.com", primary: false, verified: true },
      { email: "Primary@Example.com", primary: true, verified: true },
    ]);
    assert.equal(picked, "primary@example.com");
  });

  it("rejects when primary email is not verified even if another email is verified", () => {
    const picked = pickVerifiedGitHubEmail([
      { email: "primary@example.com", primary: true, verified: false },
      { email: "secondary@example.com", primary: false, verified: true },
    ]);
    assert.equal(picked, null);
  });

  it("falls back to verified email when no primary flag exists, else null", () => {
    assert.equal(
      pickVerifiedGitHubEmail([
        { email: "only@example.com", primary: false, verified: true },
      ]),
      "only@example.com"
    );
    assert.equal(
      pickVerifiedGitHubEmail([
        { email: "unverified@example.com", primary: false, verified: false },
      ]),
      null
    );
    assert.equal(pickVerifiedGitHubEmail([]), null);
  });
});

describe("evaluateOAuthSignIn", () => {
  it("allows Google only when email_verified is strictly true and email is present", () => {
    assert.deepEqual(
      evaluateOAuthSignIn({
        provider: "google",
        email: "Founder@Example.com",
        googleEmailVerified: true,
      }),
      { allowed: true, email: "founder@example.com" }
    );

    for (const unverified of [false, undefined, null, "true"]) {
      assert.deepEqual(
        evaluateOAuthSignIn({
          provider: "google",
          email: "founder@example.com",
          googleEmailVerified: unverified,
        }),
        {
          allowed: false,
          error: "OAuthAccountNotLinked",
          redirectUrl: LINKING_ERROR_REDIRECT,
        }
      );
    }
  });

  it("allows GitHub with verified primary email even when profile email was null", () => {
    assert.deepEqual(
      evaluateOAuthSignIn({
        provider: "github",
        email: null,
        githubEmails: [
          { email: "Founder@Example.com", primary: true, verified: true },
        ],
      }),
      { allowed: true, email: "founder@example.com" }
    );
  });

  it("rejects GitHub when primary email is unverified or no verified email exists", () => {
    assert.deepEqual(
      evaluateOAuthSignIn({
        provider: "github",
        email: "founder@example.com",
        githubEmails: [
          { email: "founder@example.com", primary: true, verified: false },
        ],
      }),
      {
        allowed: false,
        error: "OAuthAccountNotLinked",
        redirectUrl: LINKING_ERROR_REDIRECT,
      }
    );

    assert.deepEqual(
      evaluateOAuthSignIn({
        provider: "github",
        email: null,
        githubEmails: [],
      }),
      {
        allowed: false,
        error: "OAuthAccountNotLinked",
        redirectUrl: LINKING_ERROR_REDIRECT,
      }
    );
  });

  it("produces the same normalized email across Google and GitHub for safe linking", () => {
    const google = evaluateOAuthSignIn({
      provider: "google",
      email: "User@Overlap.in",
      googleEmailVerified: true,
    });
    const github = evaluateOAuthSignIn({
      provider: "github",
      email: null,
      githubEmails: [{ email: "user@overlap.in", primary: true, verified: true }],
    });

    assert.equal(google.allowed, true);
    assert.equal(github.allowed, true);
    if (google.allowed && github.allowed) {
      assert.equal(google.email, github.email);
    }
  });
});
