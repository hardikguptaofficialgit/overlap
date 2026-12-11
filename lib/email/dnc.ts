import { z } from "zod";
import type { DoNotContactEntry, DoNotContactKind } from "@/lib/types";

const emailSchema = z.string().trim().toLowerCase().email().max(200);
const DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Normalizes a do-not-contact input into either an exact email (`a@b.com`)
 * or an `@domain` pattern (`@b.com`). Returns null when invalid.
 */
export function normalizeDncEntry(
  raw: string
): { entry: string; kind: DoNotContactKind } | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || /\s/.test(cleaned) || cleaned.length > 200) {
    return null;
  }

  if (cleaned.startsWith("@")) {
    const domain = cleaned.slice(1);
    if (!DOMAIN_RE.test(domain)) {
      return null;
    }
    return { entry: `@${domain}`, kind: "domain" };
  }

  if (cleaned.includes("@")) {
    const parsed = emailSchema.safeParse(cleaned);
    if (!parsed.success) {
      return null;
    }
    return { entry: parsed.data, kind: "email" };
  }

  if (DOMAIN_RE.test(cleaned)) {
    return { entry: `@${cleaned}`, kind: "domain" };
  }

  return null;
}

/**
 * Checks whether a recipient email is blocked by an exact email or `@domain` entry
 * on the user's do-not-contact list.
 */
export function isRecipientBlockedByDnc(
  toEmail: string,
  entries: ReadonlyArray<DoNotContactEntry>
): DoNotContactEntry | null {
  const normalized = toEmail.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === normalized.length - 1) {
    return null;
  }
  const domainPattern = `@${normalized.slice(atIndex + 1)}`;

  for (const item of entries) {
    const entryLower = item.entry.trim().toLowerCase();
    if (item.kind === "email" && entryLower === normalized) {
      return item;
    }
    if (item.kind === "domain" && entryLower === domainPattern) {
      return item;
    }
  }
  return null;
}
