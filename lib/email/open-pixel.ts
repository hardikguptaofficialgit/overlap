import { randomUUID } from "node:crypto";
import { getStore, type OverlapStore } from "@/lib/store";

/** Standard 43-byte 1x1 transparent GIF. */
export const TRANSPARENT_GIF_BYTES = Buffer.from(
  "R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==",
  "base64"
);

export const OPEN_IGNORE_WINDOW_MS = 10_000;

/**
 * Records an email open event for a tracking token when found and outside the
 * initial 10-second post-send grace window. Never throws.
 */
export async function recordOpenForToken({
  token,
  userAgent,
  store = getStore(),
  nowMs = Date.now(),
}: {
  token: string;
  userAgent?: string | null;
  store?: OverlapStore;
  nowMs?: number;
}): Promise<{ recorded: boolean; reason?: string }> {
  try {
    const cleanToken = token.trim();
    if (!cleanToken || cleanToken.length > 200) {
      return { recorded: false, reason: "invalid_token" };
    }

    const sentEmail = await store.getSentEmailByOpenToken(cleanToken);
    if (!sentEmail) {
      return { recorded: false, reason: "unknown_token" };
    }

    const sentAtMs = new Date(sentEmail.sentAt).getTime();
    if (
      !Number.isNaN(sentAtMs) &&
      nowMs - sentAtMs < OPEN_IGNORE_WINDOW_MS
    ) {
      return { recorded: false, reason: "within_grace_window" };
    }

    await store.saveEmailOpen(sentEmail.userId, {
      id: randomUUID(),
      userId: sentEmail.userId,
      sentEmailId: sentEmail.id,
      draftId: sentEmail.draftId,
      openedAt: new Date(nowMs).toISOString(),
      userAgent: userAgent ? userAgent.slice(0, 300) : null,
    });

    return { recorded: true };
  } catch {
    return { recorded: false, reason: "error_ignored" };
  }
}

export function createPixelGifResponse(): Response {
  return new Response(TRANSPARENT_GIF_BYTES, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Content-Length": String(TRANSPARENT_GIF_BYTES.length),
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    },
  });
}
