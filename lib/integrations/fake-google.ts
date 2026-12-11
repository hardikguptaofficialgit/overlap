import { randomUUID } from "node:crypto";
import path from "node:path";
import { atomicWriteJson, readJsonOrDefault } from "@/lib/store/json-file";

export type FetchLike = typeof fetch;

export interface FakeGmailMessage {
  id: string;
  userId: string;
  threadId: string;
  internalDate: string;
  from: string;
  to: string;
  subject: string;
}

export interface FakeCalendarEvent {
  id: string;
  userId: string;
  summary: string;
  description?: string;
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  reminders?: unknown;
  extendedProperties?: { private?: Record<string, string> };
  htmlLink: string;
  status: string;
}

interface FakeGoogleState {
  messages: FakeGmailMessage[];
  events: FakeCalendarEvent[];
}

const DEFAULT_FAKE_STATE_PATH = path.join(
  process.cwd(),
  ".data",
  "fake-google.json"
);

const memoryStates = new Map<string, FakeGoogleState>();
let writeChain: Promise<unknown> = Promise.resolve();

/**
 * Dev-only fake Google transport flag.
 * Impossible to enable when NODE_ENV === "production".
 */
export function isFakeGoogleEnabled(): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  return process.env.OVERLAP_FAKE_GOOGLE === "true";
}

/**
 * Resolves the fetch transport for Google API calls:
 * - Explicit caller-provided `fetchFn` always wins (for unit tests).
 * - Otherwise, in dev with OVERLAP_FAKE_GOOGLE=true, routes to fake transport.
 * - Otherwise uses standard global `fetch`.
 */
export function resolveGoogleFetch(explicitFetchFn?: FetchLike): FetchLike {
  if (explicitFetchFn) {
    return explicitFetchFn;
  }
  if (isFakeGoogleEnabled()) {
    return fakeGoogleFetch;
  }
  return fetch;
}

export function buildFakeAccessToken(userId: string): string {
  const encodedUser = Buffer.from(userId, "utf8").toString("base64url");
  return `fake_acc_${encodedUser}.${randomUUID().slice(0, 8)}`;
}

export function buildFakeRefreshToken(userId: string): string {
  const encodedUser = Buffer.from(userId, "utf8").toString("base64url");
  return `fake_ref_${encodedUser}.${randomUUID().slice(0, 8)}`;
}

function extractUserIdFromAuthHeader(authHeader: string | null): string {
  if (!authHeader) return "default";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const match = token.match(/^fake_(?:acc|ref)_([^.]+)\./);
  if (!match?.[1]) return "default";
  try {
    const decoded = Buffer.from(match[1], "base64url").toString("utf8").trim();
    return decoded || "default";
  } catch {
    return "default";
  }
}

async function loadState(stateFilePath = DEFAULT_FAKE_STATE_PATH): Promise<FakeGoogleState> {
  const persisted = await readJsonOrDefault<FakeGoogleState | null>(
    stateFilePath,
    null
  );
  if (persisted && Array.isArray(persisted.messages) && Array.isArray(persisted.events)) {
    memoryStates.set(stateFilePath, persisted);
    return persisted;
  }
  const existing = memoryStates.get(stateFilePath);
  if (existing) return existing;
  const fresh: FakeGoogleState = { messages: [], events: [] };
  memoryStates.set(stateFilePath, fresh);
  return fresh;
}

async function mutateState<T>(
  mutator: (state: FakeGoogleState) => T | Promise<T>,
  stateFilePath = DEFAULT_FAKE_STATE_PATH
): Promise<T> {
  const run = async () => {
    const state = await loadState(stateFilePath);
    const result = await mutator(state);
    memoryStates.set(stateFilePath, state);
    await atomicWriteJson(stateFilePath, state);
    return result;
  };
  const next = writeChain.then(run, run);
  writeChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function parseMimeHeaders(rawBase64Url: string): {
  from: string;
  to: string;
  subject: string;
} {
  try {
    const mime = Buffer.from(rawBase64Url, "base64url").toString("utf8");
    const headerBlock = mime.split(/\r?\n\r?\n/, 1)[0] ?? "";
    const lines = headerBlock.split(/\r?\n/);
    let from = "sender@overlap.local";
    let to = "recipient@overlap.local";
    let subject = "";
    for (const line of lines) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const name = line.slice(0, idx).trim().toLowerCase();
      const val = line.slice(idx + 1).trim();
      if (name === "from") from = val;
      if (name === "to") to = val;
      if (name === "subject") subject = val;
    }
    return { from, to, subject };
  } catch {
    return {
      from: "sender@overlap.local",
      to: "recipient@overlap.local",
      subject: "",
    };
  }
}

/** Simulates an external reply on a fake Gmail thread for local dev & smoke tests. */
export async function simulateFakeGoogleReply({
  threadId,
  userId = "default",
  from = "founder@example.com",
  nowMs = Date.now() + 1000,
  stateFilePath = DEFAULT_FAKE_STATE_PATH,
}: {
  threadId: string;
  userId?: string;
  from?: string;
  nowMs?: number;
  stateFilePath?: string;
}): Promise<{ ok: true; threadId: string; messageId: string; from: string; internalDate: string } | { ok: false; error: string }> {
  if (!isFakeGoogleEnabled()) {
    return { ok: false, error: "Fake Google transport is disabled." };
  }

  return mutateState((state) => {
    const threadMsgs = state.messages.filter(
      (m) => m.threadId === threadId && (m.userId === userId || userId === "default")
    );
    if (threadMsgs.length === 0) {
      return { ok: false as const, error: "Thread not found in fake Gmail." };
    }
    const first = threadMsgs[0]!;
    const latestMs = threadMsgs.reduce((max, m) => {
      const parsed = Number.parseInt(m.internalDate, 10);
      return Number.isFinite(parsed) && parsed > max ? parsed : max;
    }, 0);
    const replyMs = Math.max(nowMs, latestMs + 1000);
    const messageId = `fake_reply_${randomUUID().slice(0, 12)}`;
    const normalizedFrom = from.trim().toLowerCase();
    const internalDate = String(replyMs);
    state.messages.push({
      id: messageId,
      userId: first.userId,
      threadId,
      internalDate,
      from: normalizedFrom,
      to: first.from,
      subject: first.subject ? `Re: ${first.subject}` : "Re: Follow-up",
    });
    return {
      ok: true as const,
      threadId,
      messageId,
      from: normalizedFrom,
      internalDate,
    };
  }, stateFilePath);
}

/** Resets fake Google state (dev/test helper). */
export async function resetFakeGoogleState(
  stateFilePath = DEFAULT_FAKE_STATE_PATH
): Promise<void> {
  await mutateState((state) => {
    state.messages = [];
    state.events = [];
  }, stateFilePath);
}

/** Creates a fake Google FetchLike backed by memory + `.data/fake-google.json`. */
export function createFakeGoogleFetch(
  stateFilePath = DEFAULT_FAKE_STATE_PATH
): FetchLike {
  return async (input, init) => {
    if (!isFakeGoogleEnabled()) {
      throw new Error("Fake Google transport is disabled in production.");
    }

    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const url = new URL(urlStr);
    const method = (
      init?.method ??
      (typeof input === "object" && "method" in input ? input.method : "GET")
    ).toUpperCase();

    const headers = new Headers(
      init?.headers ??
        (typeof input === "object" && "headers" in input
          ? input.headers
          : undefined)
    );
    const userId = extractUserIdFromAuthHeader(headers.get("authorization"));

    const readJsonBody = async (): Promise<Record<string, unknown>> => {
      if (typeof init?.body === "string") {
        return JSON.parse(init.body) as Record<string, unknown>;
      }
      return {};
    };

    // OAuth revoke & refresh
    if (urlStr.startsWith("https://oauth2.googleapis.com/revoke")) {
      return new Response(JSON.stringify({}), { status: 200 });
    }
    if (urlStr.startsWith("https://oauth2.googleapis.com/token")) {
      return new Response(
        JSON.stringify({
          access_token: buildFakeAccessToken(userId),
          expires_in: 3600,
        }),
        { status: 200 }
      );
    }

    // Gmail send
    if (
      urlStr === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send" &&
      method === "POST"
    ) {
      const body = await readJsonBody();
      const raw = typeof body.raw === "string" ? body.raw : "";
      const parsed = parseMimeHeaders(raw);
      const id = `fake_msg_${randomUUID().slice(0, 12)}`;
      const threadId = `fake_thr_${randomUUID().slice(0, 12)}`;
      await mutateState((state) => {
        state.messages.push({
          id,
          userId,
          threadId,
          internalDate: String(Date.now()),
          from: parsed.from,
          to: parsed.to,
          subject: parsed.subject,
        });
      }, stateFilePath);
      return new Response(JSON.stringify({ id, threadId }), { status: 200 });
    }

    // Gmail threads.get
    const threadPrefix = "https://gmail.googleapis.com/gmail/v1/users/me/threads/";
    if (urlStr.startsWith(threadPrefix) && method === "GET") {
      const threadId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
      const state = await loadState(stateFilePath);
      const msgs = state.messages.filter(
        (m) => m.threadId === threadId && m.userId === userId
      );
      if (msgs.length === 0) {
        return new Response(JSON.stringify({ error: { code: 404 } }), {
          status: 404,
        });
      }
      return new Response(
        JSON.stringify({
          id: threadId,
          messages: msgs.map((m) => ({
            id: m.id,
            internalDate: m.internalDate,
            payload: {
              headers: [
                { name: "From", value: m.from },
                { name: "To", value: m.to },
                { name: "Subject", value: m.subject },
                {
                  name: "Date",
                  value: new Date(Number.parseInt(m.internalDate, 10)).toUTCString(),
                },
              ],
            },
          })),
        }),
        { status: 200 }
      );
    }

    // Calendar events collection
    const calBase = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
    if (url.origin + url.pathname === calBase) {
      if (method === "GET") {
        const timeMinParam = url.searchParams.get("timeMin");
        const timeMaxParam = url.searchParams.get("timeMax");
        const maxResultsParam = Number.parseInt(
          url.searchParams.get("maxResults") ?? "50",
          10
        );
        const maxResults =
          Number.isFinite(maxResultsParam) && maxResultsParam > 0
            ? maxResultsParam
            : 50;
        const timeMinMs = timeMinParam ? Date.parse(timeMinParam) : -Infinity;
        const timeMaxMs = timeMaxParam ? Date.parse(timeMaxParam) : Infinity;

        const state = await loadState(stateFilePath);
        const items = state.events
          .filter((evt) => evt.userId === userId)
          .filter((evt) => {
            const startRaw = evt.start.dateTime ?? evt.start.date ?? "";
            const ms = Date.parse(startRaw);
            if (Number.isNaN(ms)) return true;
            return ms >= timeMinMs && ms <= timeMaxMs;
          })
          .sort((a, b) =>
            (a.start.dateTime ?? a.start.date ?? "").localeCompare(
              b.start.dateTime ?? b.start.date ?? ""
            )
          )
          .slice(0, maxResults);

        return new Response(JSON.stringify({ items }), { status: 200 });
      }

      if (method === "POST") {
        const body = await readJsonBody();
        const id = `fake_cal_${randomUUID().slice(0, 12)}`;
        const event: FakeCalendarEvent = {
          id,
          userId,
          summary: typeof body.summary === "string" ? body.summary : "Follow up",
          description:
            typeof body.description === "string" ? body.description : undefined,
          start: (body.start as FakeCalendarEvent["start"]) ?? {},
          end: (body.end as FakeCalendarEvent["end"]) ?? {},
          reminders: body.reminders,
          extendedProperties:
            body.extendedProperties as FakeCalendarEvent["extendedProperties"],
          htmlLink: `https://calendar.google.com/calendar/event?eid=${encodeURIComponent(id)}`,
          status: "confirmed",
        };
        await mutateState((state) => {
          state.events.push(event);
        }, stateFilePath);
        return new Response(JSON.stringify(event), { status: 200 });
      }
    }

    // Calendar single event
    if (
      (url.origin + url.pathname).startsWith(`${calBase}/`) ||
      urlStr.startsWith(`${calBase}/`)
    ) {
      const eventId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
      if (method === "PATCH" || method === "PUT") {
        const body = await readJsonBody();
        const updated = await mutateState((state) => {
          const idx = state.events.findIndex(
            (evt) => evt.id === eventId && evt.userId === userId
          );
          if (idx === -1) return null;
          const prev = state.events[idx]!;
          const next: FakeCalendarEvent = {
            ...prev,
            summary:
              typeof body.summary === "string" ? body.summary : prev.summary,
            description:
              typeof body.description === "string"
                ? body.description
                : prev.description,
            start: (body.start as FakeCalendarEvent["start"]) ?? prev.start,
            end: (body.end as FakeCalendarEvent["end"]) ?? prev.end,
            reminders: body.reminders ?? prev.reminders,
            extendedProperties:
              (body.extendedProperties as FakeCalendarEvent["extendedProperties"]) ??
              prev.extendedProperties,
          };
          state.events[idx] = next;
          return next;
        }, stateFilePath);
        if (!updated) {
          return new Response(JSON.stringify({ error: { code: 404 } }), {
            status: 404,
          });
        }
        return new Response(JSON.stringify(updated), { status: 200 });
      }

      if (method === "DELETE") {
        const removed = await mutateState((state) => {
          const before = state.events.length;
          state.events = state.events.filter(
            (evt) => !(evt.id === eventId && evt.userId === userId)
          );
          return state.events.length < before;
        }, stateFilePath);
        if (!removed) {
          return new Response(JSON.stringify({ error: { code: 404 } }), {
            status: 404,
          });
        }
        return new Response(null, { status: 204 });
      }
    }

    return new Response(
      JSON.stringify({ error: `Unhandled fake Google route: ${method} ${urlStr}` }),
      { status: 404 }
    );
  };
}

export const fakeGoogleFetch: FetchLike = createFakeGoogleFetch();
