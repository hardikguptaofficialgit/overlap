import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { SendGuardError } from "@/lib/guards/send-guard";
import {
  DEFAULT_RESEND_FROM,
  SendEmailError,
  fromAddress,
  isResendConfigured,
  sendTestEmail,
  type ResendClientLike,
  type ResendSendPayload,
} from "./send-test";

describe("lib/email/send-test", () => {
  const originalKey = process.env.RESEND_API_KEY;
  const originalFrom = process.env.RESEND_FROM;

  beforeEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM;
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.RESEND_API_KEY;
    } else {
      process.env.RESEND_API_KEY = originalKey;
    }

    if (originalFrom === undefined) {
      delete process.env.RESEND_FROM;
    } else {
      process.env.RESEND_FROM = originalFrom;
    }
  });

  it("reports configured vs unconfigured accurately", () => {
    assert.equal(isResendConfigured(), false);

    process.env.RESEND_API_KEY = "   ";
    assert.equal(isResendConfigured(), false);

    process.env.RESEND_API_KEY = "re_test_mock_key";
    assert.equal(isResendConfigured(), true);
  });

  it("defaults fromAddress to Overlap <onboarding@resend.dev> and honors RESEND_FROM", () => {
    assert.equal(fromAddress(), DEFAULT_RESEND_FROM);
    assert.equal(fromAddress(), "Overlap <onboarding@resend.dev>");

    process.env.RESEND_FROM = "  Custom <hello@example.com>  ";
    assert.equal(fromAddress(), "Custom <hello@example.com>");
  });

  it("throws SEND_NOT_CONFIGURED and never calls Resend when RESEND_API_KEY is missing", async () => {
    let called = false;
    const mockClient: ResendClientLike = {
      emails: {
        async send() {
          called = true;
          return { data: { id: "should-not-happen" }, error: null };
        },
      },
    };

    await assert.rejects(
      () =>
        sendTestEmail({
          userId: "user-1",
          to: "me@example.com",
          testEmail: "me@example.com",
          subject: "Test subject",
          text: "Test body",
          resendClient: mockClient,
        }),
      (err: unknown) =>
        err instanceof SendEmailError && err.code === "SEND_NOT_CONFIGURED"
    );
    assert.equal(called, false);
  });

  it("blocks a founder address via assertCanSend and never calls Resend", async () => {
    process.env.RESEND_API_KEY = "re_test_mock_key";
    let called = false;
    const mockClient: ResendClientLike = {
      emails: {
        async send() {
          called = true;
          return { data: { id: "should-not-happen" }, error: null };
        },
      },
    };

    await assert.rejects(
      () =>
        sendTestEmail({
          userId: "user-1",
          to: "founder@startup.in",
          testEmail: "me@example.com",
          subject: "Hello founder",
          text: "Should be blocked before Resend.",
          resendClient: mockClient,
        }),
      (err: unknown) =>
        err instanceof SendGuardError && err.code === "SEND_RESTRICTED_TO_SELF"
    );
    assert.equal(called, false);
  });

  it("returns message id from mock Resend client when configured and self-addressed", async () => {
    process.env.RESEND_API_KEY = "re_test_mock_key";
    const capturedPayloads: ResendSendPayload[] = [];

    const mockClient: ResendClientLike = {
      emails: {
        async send(payload) {
          capturedPayloads.push(payload);
          return { data: { id: "email_123_mock" }, error: null };
        },
      },
    };

    const result = await sendTestEmail({
      userId: "user-1",
      to: "Me@Example.com",
      testEmail: "me@example.com",
      subject: "Quick hello",
      text: "Testing self-only send.",
      resendClient: mockClient,
    });

    assert.deepEqual(result, { id: "email_123_mock" });
    assert.equal(capturedPayloads.length, 1);
    assert.equal(capturedPayloads[0]?.from, "Overlap <onboarding@resend.dev>");
    assert.equal(capturedPayloads[0]?.to, "Me@Example.com");
    assert.equal(capturedPayloads[0]?.subject, "Quick hello");
    assert.equal(capturedPayloads[0]?.text, "Testing self-only send.");
  });

  it("throws SEND_FAILED when Resend returns an error", async () => {
    process.env.RESEND_API_KEY = "re_test_mock_key";

    const mockClient: ResendClientLike = {
      emails: {
        async send() {
          return {
            data: null,
            error: { message: "Provider rejected", name: "validation_error" },
          };
        },
      },
    };

    await assert.rejects(
      () =>
        sendTestEmail({
          userId: "user-1",
          to: "me@example.com",
          testEmail: "me@example.com",
          subject: "Quick hello",
          text: "Testing failure.",
          resendClient: mockClient,
        }),
      (err: unknown) =>
        err instanceof SendEmailError && err.code === "SEND_FAILED"
    );
  });
});
