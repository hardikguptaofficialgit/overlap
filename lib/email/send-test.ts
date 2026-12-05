import { Resend } from "resend";
import { assertCanSend } from "@/lib/guards/send-guard";

export const DEFAULT_RESEND_FROM = "Overlap <onboarding@resend.dev>";

export class SendEmailError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SendEmailError";
    this.code = code;
  }
}

export interface ResendSendPayload {
  from: string;
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
}

export interface ResendClientLike {
  emails: {
    send(payload: ResendSendPayload): Promise<{
      data: { id: string } | null;
      error: { message?: string; name?: string } | null;
    }>;
  };
}

export interface SendTestEmailInput {
  userId: string;
  to: string;
  testEmail: string | null | undefined;
  subject: string;
  html?: string;
  text: string;
  resendClient?: ResendClientLike;
}

/** True only when RESEND_API_KEY is a non-empty string. */
export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/** Returns configured RESEND_FROM or default onboarding sender address. */
export function fromAddress(): string {
  const configured = process.env.RESEND_FROM?.trim();
  return configured && configured.length > 0
    ? configured
    : DEFAULT_RESEND_FROM;
}

/** Escapes plain text into minimal safe HTML paragraphs for email clients. */
export function formatPlainTextAsHtml(text: string): string {
  const escaped = text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

  const paragraphs = escaped
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
    .map((block) => `<p>${block.replaceAll("\n", "<br />")}</p>`);

  return paragraphs.join("\n") || "<p></p>";
}

/**
 * Sends a self-only test email via Resend.
 * Enforces assertCanSend({ userId, to, testEmail }) and configuration checks
 * before any Resend API call.
 */
export async function sendTestEmail({
  userId,
  to,
  testEmail,
  subject,
  html,
  text,
  resendClient,
}: SendTestEmailInput): Promise<{ id: string }> {
  assertCanSend({ userId, to, testEmail });

  if (!isResendConfigured()) {
    throw new SendEmailError(
      "SEND_NOT_CONFIGURED",
      "Sending is not set up on this server."
    );
  }

  const trimmedSubject = subject.trim();
  const trimmedText = text.trim();
  if (!trimmedSubject || !trimmedText) {
    throw new SendEmailError(
      "INVALID_EMAIL_CONTENT",
      "Subject and body are required before sending."
    );
  }

  const client: ResendClientLike =
    resendClient ?? new Resend(process.env.RESEND_API_KEY!.trim());

  let response: {
    data: { id: string } | null;
    error: { message?: string; name?: string } | null;
  };
  try {
    response = await client.emails.send({
      from: fromAddress(),
      to: to.trim(),
      subject: trimmedSubject,
      text: trimmedText,
      html: html ?? formatPlainTextAsHtml(trimmedText),
    });
  } catch {
    throw new SendEmailError(
      "SEND_FAILED",
      "Could not reach the email provider. Please try again."
    );
  }

  if (response.error || !response.data?.id) {
    throw new SendEmailError(
      "SEND_FAILED",
      "The email provider could not send this test email."
    );
  }

  return { id: response.data.id };
}
