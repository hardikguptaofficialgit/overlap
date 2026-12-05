import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SendGuardError, assertCanSend } from "./send-guard";

describe("assertCanSend", () => {
  it("allows sending only when recipient matches the user's own testEmail", () => {
    assert.doesNotThrow(() =>
      assertCanSend({
        userId: "user-1",
        to: "Rohan@Example.com",
        testEmail: "rohan@example.com",
      })
    );
  });

  it("throws when sending to another person", () => {
    assert.throws(
      () =>
        assertCanSend({
          userId: "user-1",
          to: "founder@startup.in",
          testEmail: "rohan@example.com",
        }),
      (err: unknown) =>
        err instanceof SendGuardError && err.code === "SEND_RESTRICTED_TO_SELF"
    );
  });

  it("throws when userId, recipient, or testEmail is missing or invalid", () => {
    assert.throws(
      () =>
        assertCanSend({
          userId: "",
          to: "rohan@example.com",
          testEmail: "rohan@example.com",
        }),
      (err: unknown) =>
        err instanceof SendGuardError && err.code === "UNAUTHORIZED"
    );

    assert.throws(
      () =>
        assertCanSend({
          userId: "user-1",
          to: "not-an-email",
          testEmail: "rohan@example.com",
        }),
      (err: unknown) =>
        err instanceof SendGuardError && err.code === "INVALID_RECIPIENT"
    );

    assert.throws(
      () =>
        assertCanSend({
          userId: "user-1",
          to: "rohan@example.com",
          testEmail: null,
        }),
      (err: unknown) =>
        err instanceof SendGuardError && err.code === "SEND_DISABLED"
    );
  });
});
