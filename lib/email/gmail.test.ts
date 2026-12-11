import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildGmailMimeMessage,
  encodeMimeSubject,
  GMAIL_SEND_URL,
  GmailSendError,
  sendGmailMessage,
} from "./gmail";

describe("lib/email/gmail", () => {
  it("builds RFC 2822 multipart/alternative MIME with encoded unicode subject, no Reply-To, and base64url", () => {
    const subject = "IIT Roorkee × Razorpay — Quick note 🚀";
    const encoded = encodeMimeSubject(subject);
    assert.ok(encoded.startsWith("=?UTF-8?B?"));

    const { mime, raw } = buildGmailMimeMessage({
      from: "alice@gmail.com",
      to: "harshil@razorpay.com",
      subject,
      text: "Hi Harshil,\n\nQuick note on Razorpay.\n\nBest, Alice",
      openPixelUrl: "https://overlap.app/api/t/o/tok123",
      boundary: "test-boundary-1",
    });

    assert.ok(mime.includes("From: alice@gmail.com\r\n"));
    assert.ok(mime.includes("To: harshil@razorpay.com\r\n"));
    assert.ok(mime.includes("Subject: =?UTF-8?B?"));
    assert.equal(/^Reply-To:/im.test(mime), false);
    assert.ok(
      mime.includes('Content-Type: multipart/alternative; boundary="test-boundary-1"')
    );
    assert.ok(mime.includes('Content-Type: text/plain; charset="UTF-8"'));
    assert.ok(mime.includes('Content-Type: text/html; charset="UTF-8"'));

    // Base64url has no +, /, or =
    assert.equal(/[+/=]/.test(raw), false);
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    assert.equal(decoded, mime);

    // HTML part includes open tracking pixel
    const htmlPartB64 = mime.split('Content-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1]!.split("\r\n\r\n--test-boundary-1--")[0]!;
    const htmlDecoded = Buffer.from(htmlPartB64.replace(/\r\n/g, ""), "base64").toString("utf8");
    assert.ok(
      htmlDecoded.includes('<img src="https://overlap.app/api/t/o/tok123" width="1" height="1"')
    );
  });

  it("sends base64url MIME via injected fetch and handles 401 reconnect_required", async () => {
    let seenUrl = "";
    let seenAuth = "";
    const res = await sendGmailMessage({
      accessToken: "tok-1",
      from: "alice@gmail.com",
      to: "founder@startup.in",
      subject: "Quick note",
      text: "Hello!",
      fetchFn: async (input, init) => {
        seenUrl = String(input);
        seenAuth = new Headers(init?.headers).get("Authorization") ?? "";
        const body = JSON.parse(String(init?.body)) as { raw?: string };
        assert.ok(body.raw && !/[+/=]/.test(body.raw));
        return new Response(
          JSON.stringify({ id: "gm-100", threadId: "th-200" }),
          { status: 200 }
        );
      },
    });
    assert.equal(seenUrl, GMAIL_SEND_URL);
    assert.equal(seenAuth, "Bearer tok-1");
    assert.deepEqual(res, { gmailMessageId: "gm-100", threadId: "th-200" });

    await assert.rejects(
      () =>
        sendGmailMessage({
          accessToken: "expired",
          from: "alice@gmail.com",
          to: "founder@startup.in",
          subject: "Quick note",
          text: "Hello!",
          fetchFn: async () => new Response("Unauthorized", { status: 401 }),
        }),
      (err: unknown) =>
        err instanceof GmailSendError &&
        err.code === "reconnect_required" &&
        err.status === 412
    );
  });
});
