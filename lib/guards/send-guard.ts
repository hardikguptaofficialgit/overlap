import { z } from "zod";

const emailSchema = z.string().trim().toLowerCase().email();

export class SendGuardError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SendGuardError";
    this.code = code;
  }
}

export interface SendGuardInput {
  userId: string;
  to: string;
  testEmail?: string | null;
}

/**
 * Placeholder outreach send guard.
 * Until live email delivery is enabled in a later milestone, sending is locked
 * down so a user can only send a test email to their own signed-in address.
 */
export function assertCanSend({
  userId,
  to,
  testEmail,
}: SendGuardInput): void {
  if (!userId.trim()) {
    throw new SendGuardError(
      "UNAUTHORIZED",
      "A signed-in user is required before sending."
    );
  }

  const parsedTo = emailSchema.safeParse(to);
  if (!parsedTo.success) {
    throw new SendGuardError(
      "INVALID_RECIPIENT",
      "Recipient address must be a valid email."
    );
  }

  const parsedTestEmail = testEmail ? emailSchema.safeParse(testEmail) : null;
  if (!parsedTestEmail || !parsedTestEmail.success) {
    throw new SendGuardError(
      "SEND_DISABLED",
      "Outbound sending is disabled until your signed-in test email is verified."
    );
  }

  if (parsedTo.data !== parsedTestEmail.data) {
    throw new SendGuardError(
      "SEND_RESTRICTED_TO_SELF",
      "Outbound sending is restricted to your own signed-in email address."
    );
  }
}
