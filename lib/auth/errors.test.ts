import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUTH_ERROR_MESSAGES, getAuthErrorMessage } from "./errors";

describe("getAuthErrorMessage", () => {
  it("returns null when no error code is provided", () => {
    assert.equal(getAuthErrorMessage(undefined), null);
    assert.equal(getAuthErrorMessage(null), null);
    assert.equal(getAuthErrorMessage(""), null);
    assert.equal(getAuthErrorMessage("   "), null);
  });

  it("maps every documented Auth.js error code to a friendly message", () => {
    const codes = [
      "OAuthAccountNotLinked",
      "AccessDenied",
      "Configuration",
      "Verification",
      "OAuthCallbackError",
      "OAuthSignin",
      "Callback",
      "SessionRequired",
      "CredentialsSignin",
    ] as const;

    for (const code of codes) {
      const msg = getAuthErrorMessage(code);
      assert.ok(msg && msg.length > 10, `Missing message for ${code}`);
      assert.equal(msg, AUTH_ERROR_MESSAGES[code]);
      assert.equal(msg.toLowerCase().includes("real"), false);
    }
  });

  it("falls back to default message for unknown error codes", () => {
    assert.equal(
      getAuthErrorMessage("SomeUnknownCode"),
      AUTH_ERROR_MESSAGES.Default
    );
  });
});
