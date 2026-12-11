import { randomBytes } from "node:crypto";
import { formatPlainTextAsHtml } from "@/lib/email/send-test";
import { resolveGoogleFetch } from "@/lib/integrations/fake-google";
import type { FetchLike } from "@/lib/integrations/google";

export const GMAIL_SEND_URL =
  "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

export type GmailSendErrorCode =
  | "reconnect_required"
  | "GMAIL_SEND_FAILED"
  | "INVALID_EMAIL_CONTENT";

export class GmailSendError extends Error {
  readonly code: GmailSendErrorCode;
  readonly status: number;

  constructor(code: GmailSendErrorCode, status: number, message: string) {
    super(message);
    this.name = "GmailSendError";
    this.code = code;
    this.status = status;
  }
}

function stripHeaderBreaks(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Encodes an email Subject header using RFC 2047 UTF-8 Base64 encoded-words
 * when non-ASCII characters are present.
 */
export function encodeMimeSubject(rawSubject: string): string {
  const clean = stripHeaderBreaks(rawSubject);
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }

  // Split into UTF-8 chunks <= 45 bytes so each encoded-word stays <= 75 chars
  const words: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of clean) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (currentBytes + chBytes > 45 && current.length > 0) {
      words.push(
        `=?UTF-8?B?${Buffer.from(current, "utf8").toString("base64")}?=`
      );
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    words.push(`=?UTF-8?B?${Buffer.from(current, "utf8").toString("base64")}?=`);
  }

  return words.join("\r\n ");
}

function wrapBase64(b64: string, width = 76): string {
  if (b64.length <= width) return b64;
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join("\r\n");
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export interface BuildGmailMimeInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  openPixelUrl?: string | null;
  boundary?: string;
}

/**
 * Builds an RFC 2822 multipart/alternative MIME message (UTF-8 text + html,
 * RFC 2047 encoded subject, no Reply-To header) and returns both the raw
 * MIME string and its base64url encoding for Gmail API `messages.send`.
 */
export function buildGmailMimeMessage({
  from,
  to,
  subject,
  text,
  html,
  openPixelUrl,
  boundary,
}: BuildGmailMimeInput): { mime: string; raw: string } {
  const safeFrom = stripHeaderBreaks(from);
  const safeTo = stripHeaderBreaks(to);
  const encodedSubject = encodeMimeSubject(subject);
  const partBoundary =
    boundary?.trim() || `overlap_${randomBytes(12).toString("hex")}`;

  const cleanText = text.replace(/\r\n/g, "\n");
  let htmlBody = html ?? formatPlainTextAsHtml(cleanText);
  if (openPixelUrl) {
    htmlBody = `${htmlBody}\n<img src="${escapeHtmlAttr(openPixelUrl)}" width="1" height="1" alt="" style="display:none" />`;
  }

  const textB64 = wrapBase64(Buffer.from(cleanText, "utf8").toString("base64"));
  const htmlB64 = wrapBase64(Buffer.from(htmlBody, "utf8").toString("base64"));

  const lines = [
    `From: ${safeFrom}`,
    `To: ${safeTo}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${partBoundary}"`,
    "",
    `--${partBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    textB64,
    "",
    `--${partBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    htmlB64,
    "",
    `--${partBoundary}--`,
    "",
  ];

  const mime = lines.join("\r\n");
  const raw = Buffer.from(mime, "utf8").toString("base64url");
  return { mime, raw };
}

/** Sends a MIME message via the authenticated user's Gmail API. */
export async function sendGmailMessage({
  accessToken,
  from,
  to,
  subject,
  text,
  html,
  openPixelUrl,
  fetchFn,
}: BuildGmailMimeInput & {
  accessToken: string;
  fetchFn?: FetchLike;
}): Promise<{ gmailMessageId: string; threadId: string }> {
  const resolvedFetch = resolveGoogleFetch(fetchFn);
  if (!subject.trim() || !text.trim()) {
    throw new GmailSendError(
      "INVALID_EMAIL_CONTENT",
      400,
      "Subject and body are required before sending."
    );
  }

  const { raw } = buildGmailMimeMessage({
    from,
    to,
    subject,
    text,
    html,
    openPixelUrl,
  });

  let res: Response;
  try {
    res = await resolvedFetch(GMAIL_SEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    });
  } catch {
    throw new GmailSendError(
      "GMAIL_SEND_FAILED",
      502,
      "Could not reach Gmail right now. Please try again."
    );
  }

  if (res.status === 401) {
    throw new GmailSendError(
      "reconnect_required",
      412,
      "Your Gmail permission expired or was revoked. Reconnect Gmail in Settings."
    );
  }

  let data: { id?: string; threadId?: string } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    data = {};
  }

  if (!res.ok || !data.id || !data.threadId) {
    throw new GmailSendError(
      "GMAIL_SEND_FAILED",
      502,
      "Gmail could not send this message right now. Please try again."
    );
  }

  return {
    gmailMessageId: data.id,
    threadId: data.threadId,
  };
}
