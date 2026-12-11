import { resolveGoogleFetch } from "@/lib/integrations/fake-google";
import {
  CALENDAR_EVENTS_SCOPE,
  type FetchLike,
  getAccessToken,
  IntegrationError,
  markGoogleIntegrationRevoked,
} from "@/lib/integrations/google";
import { getStore, type OverlapStore } from "@/lib/store";
import type { Task } from "@/lib/types";

export const GOOGLE_CALENDAR_EVENTS_URL =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export const CALENDAR_TIMEZONE = "Asia/Kolkata";
const IST_OFFSET_MS = 330 * 60 * 1000;
const EVENT_DURATION_MS = 15 * 60 * 1000;
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

export type CalendarErrorCode =
  | "CALENDAR_NOT_CONNECTED"
  | "reconnect_required"
  | "EVENT_NOT_FOUND"
  | "CALENDAR_API_FAILED"
  | "INVALID_DUE_AT";

export class CalendarError extends Error {
  readonly code: CalendarErrorCode;
  readonly status: number;

  constructor(code: CalendarErrorCode, status: number, message: string) {
    super(message);
    this.name = "CalendarError";
    this.code = code;
    this.status = status;
  }
}

export interface CalendarEventRecord {
  id: string;
  summary: string;
  description: string | null;
  htmlLink: string | null;
  start: string;
  end: string | null;
  overlapTaskId: string | null;
}

export interface CalendarEventContext {
  task: Task;
  personName?: string | null;
  companyName?: string | null;
  draftSubject?: string | null;
  origin?: string | null;
}

export interface CalendarAuthOptions {
  store?: OverlapStore;
  fetchFn?: FetchLike;
  clientId?: string;
  clientSecret?: string;
  authSecret?: string;
  nowMs?: number;
}

function formatKolkataRfc3339(ms: number): string {
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  const hour = String(ist.getUTCHours()).padStart(2, "0");
  const minute = String(ist.getUTCMinutes()).padStart(2, "0");
  const second = String(ist.getUTCSeconds()).padStart(2, "0");
  return `${year}-${month}-${day}T${hour}:${minute}:${second}+05:30`;
}

/**
 * Returns an ISO UTC timestamp for 10:00 Asia/Kolkata on the day of `base`
 * plus `daysOffset` calendar days.
 */
export function computeKolkataTenAmIso(
  base: Date | string | number,
  daysOffset = 0
): string {
  const baseMs =
    typeof base === "number"
      ? base
      : base instanceof Date
        ? base.getTime()
        : Date.parse(base);
  const resolvedMs = Number.isNaN(baseMs) ? Date.now() : baseMs;
  const ist = new Date(resolvedMs + IST_OFFSET_MS);
  const utcMs =
    Date.UTC(
      ist.getUTCFullYear(),
      ist.getUTCMonth(),
      ist.getUTCDate() + daysOffset,
      10,
      0,
      0,
      0
    ) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/** Returns the `YYYY-MM-DD` calendar key in Asia/Kolkata for `value`. */
export function getKolkataDateKey(value: Date | string | number): string {
  const ms =
    typeof value === "number"
      ? value
      : value instanceof Date
        ? value.getTime()
        : Date.parse(value);
  const resolvedMs = Number.isNaN(ms) ? Date.now() : ms;
  const ist = new Date(resolvedMs + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Returns today's and tomorrow's `YYYY-MM-DD` keys in Asia/Kolkata. */
export function getDefaultTaskDateKeys(nowMs = Date.now()): {
  todayKolkataKey: string;
  tomorrowKolkataKey: string;
} {
  return {
    todayKolkataKey: getKolkataDateKey(nowMs),
    tomorrowKolkataKey: getKolkataDateKey(nowMs + 24 * 60 * 60 * 1000),
  };
}

/**
 * Parses a date (`YYYY-MM-DD` -> 10:00 Asia/Kolkata) or full ISO timestamp
 * and returns a 15-minute start/end window in Asia/Kolkata RFC3339 format.
 */
export function resolveCalendarEventWindow(dueAt: string): {
  startDateTime: string;
  endDateTime: string;
  timeZone: string;
} {
  const trimmed = dueAt.trim();
  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let startMs: number;

  if (dateOnly) {
    const year = Number.parseInt(dateOnly[1]!, 10);
    const month = Number.parseInt(dateOnly[2]!, 10);
    const day = Number.parseInt(dateOnly[3]!, 10);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      throw new CalendarError("INVALID_DUE_AT", 400, "Invalid task due date.");
    }
    startMs = Date.UTC(year, month - 1, day, 10, 0, 0, 0) - IST_OFFSET_MS;
  } else {
    startMs = Date.parse(trimmed);
    if (Number.isNaN(startMs)) {
      throw new CalendarError("INVALID_DUE_AT", 400, "Invalid task due date.");
    }
  }

  const endMs = startMs + EVENT_DURATION_MS;
  return {
    startDateTime: formatKolkataRfc3339(startMs),
    endDateTime: formatKolkataRfc3339(endMs),
    timeZone: CALENDAR_TIMEZONE,
  };
}

/** Builds the Google Calendar event insert/patch payload for an Overlap task. */
export function buildCalendarEventPayload({
  task,
  personName,
  companyName,
  draftSubject,
  origin,
}: CalendarEventContext) {
  const window = resolveCalendarEventWindow(task.dueAt);
  const cleanPerson = personName?.trim() || "";
  const cleanCompany = companyName?.trim() || "";
  const summary =
    cleanPerson && cleanCompany
      ? `Follow up: ${cleanPerson} (${cleanCompany})`
      : cleanPerson
        ? `Follow up: ${cleanPerson}`
        : task.title.trim();

  const cleanOrigin = origin?.trim().replace(/\/+$/, "") || "";
  const trackLink = cleanOrigin ? `${cleanOrigin}/track` : "/track";

  const descriptionLines: string[] = [];
  const cleanSubject = draftSubject?.trim() || "";
  const cleanNotes = task.notes?.trim() || "";
  if (cleanSubject) {
    descriptionLines.push(`Draft subject: ${cleanSubject}`);
  }
  if (cleanNotes && cleanNotes !== `Draft: ${cleanSubject}`) {
    descriptionLines.push(`Notes: ${cleanNotes}`);
  }
  descriptionLines.push(`Board: ${trackLink}`);

  return {
    summary,
    description: descriptionLines.join("\n"),
    start: {
      dateTime: window.startDateTime,
      timeZone: window.timeZone,
    },
    end: {
      dateTime: window.endDateTime,
      timeZone: window.timeZone,
    },
    reminders: {
      useDefault: false,
      overrides: [{ method: "popup", minutes: 10 }],
    },
    extendedProperties: {
      private: {
        overlapTaskId: task.id,
      },
    },
  };
}

interface RawGoogleCalendarEvent {
  id?: string;
  summary?: string;
  description?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
}

function normalizeGoogleEvent(
  raw: RawGoogleCalendarEvent
): CalendarEventRecord {
  return {
    id: raw.id ?? "",
    summary: raw.summary?.trim() || "Untitled event",
    description: raw.description ?? null,
    htmlLink: raw.htmlLink ?? null,
    start: raw.start?.dateTime ?? raw.start?.date ?? "",
    end: raw.end?.dateTime ?? raw.end?.date ?? null,
    overlapTaskId: raw.extendedProperties?.private?.overlapTaskId ?? null,
  };
}

async function resolveCalendarAccessToken(
  userId: string,
  opts: CalendarAuthOptions
): Promise<{
  accessToken: string;
  store: OverlapStore;
  fetchFn: FetchLike;
  nowMs: number;
}> {
  const store = opts.store ?? getStore();
  const fetchFn = resolveGoogleFetch(opts.fetchFn);
  const nowMs = opts.nowMs ?? Date.now();

  try {
    const accessToken = await getAccessToken(userId, CALENDAR_EVENTS_SCOPE, {
      store,
      fetchFn,
      clientId: opts.clientId,
      clientSecret: opts.clientSecret,
      authSecret: opts.authSecret,
      nowMs,
    });
    return { accessToken, store, fetchFn, nowMs };
  } catch (err) {
    if (err instanceof IntegrationError) {
      if (err.code === "reconnect_required") {
        throw new CalendarError("reconnect_required", 412, err.message);
      }
      if (err.code === "not_connected" || err.code === "scope_missing") {
        throw new CalendarError("CALENDAR_NOT_CONNECTED", 412, err.message);
      }
      if (err.code === "not_configured") {
        throw new CalendarError("CALENDAR_API_FAILED", 503, err.message);
      }
      throw new CalendarError("CALENDAR_API_FAILED", 502, err.message);
    }
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Could not verify Google Calendar access."
    );
  }
}

/** Inserts a 15-minute follow-up event on the user's primary Google Calendar. */
export async function createEvent(
  input: CalendarEventContext & CalendarAuthOptions & { userId: string }
): Promise<CalendarEventRecord> {
  const payload = buildCalendarEventPayload(input);
  const { accessToken, store, fetchFn, nowMs } =
    await resolveCalendarAccessToken(input.userId, input);

  let res: Response;
  try {
    res = await fetchFn(GOOGLE_CALENDAR_EVENTS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Could not reach Google Calendar right now."
    );
  }

  if (res.status === 401) {
    await markGoogleIntegrationRevoked(input.userId, store, nowMs);
    throw new CalendarError(
      "reconnect_required",
      412,
      "Google Calendar access was revoked or expired. Reconnect in Settings."
    );
  }

  let data: RawGoogleCalendarEvent = {};
  try {
    data = (await res.json()) as RawGoogleCalendarEvent;
  } catch {
    data = {};
  }

  if (!res.ok || !data.id) {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Google Calendar could not create this event right now."
    );
  }

  return normalizeGoogleEvent(data);
}

/** Updates an existing Google Calendar event on the user's primary calendar. */
export async function updateEvent(
  input: CalendarEventContext &
    CalendarAuthOptions & { userId: string; eventId: string }
): Promise<CalendarEventRecord> {
  const payload = buildCalendarEventPayload(input);
  const { accessToken, store, fetchFn, nowMs } =
    await resolveCalendarAccessToken(input.userId, input);

  let res: Response;
  try {
    res = await fetchFn(
      `${GOOGLE_CALENDAR_EVENTS_URL}/${encodeURIComponent(input.eventId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );
  } catch {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Could not reach Google Calendar right now."
    );
  }

  if (res.status === 401) {
    await markGoogleIntegrationRevoked(input.userId, store, nowMs);
    throw new CalendarError(
      "reconnect_required",
      412,
      "Google Calendar access was revoked or expired. Reconnect in Settings."
    );
  }

  if (res.status === 404 || res.status === 410) {
    throw new CalendarError(
      "EVENT_NOT_FOUND",
      404,
      "Calendar event no longer exists."
    );
  }

  let data: RawGoogleCalendarEvent = {};
  try {
    data = (await res.json()) as RawGoogleCalendarEvent;
  } catch {
    data = {};
  }

  if (!res.ok || !data.id) {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Google Calendar could not update this event right now."
    );
  }

  return normalizeGoogleEvent(data);
}

/** Deletes a Google Calendar event; 404 and 410 are treated as already gone. */
export async function deleteEvent(
  input: CalendarAuthOptions & { userId: string; eventId: string }
): Promise<{ deleted: true; alreadyGone: boolean }> {
  const { accessToken, store, fetchFn, nowMs } =
    await resolveCalendarAccessToken(input.userId, input);

  let res: Response;
  try {
    res = await fetchFn(
      `${GOOGLE_CALENDAR_EVENTS_URL}/${encodeURIComponent(input.eventId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
  } catch {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Could not reach Google Calendar right now."
    );
  }

  if (res.status === 401) {
    await markGoogleIntegrationRevoked(input.userId, store, nowMs);
    throw new CalendarError(
      "reconnect_required",
      412,
      "Google Calendar access was revoked or expired. Reconnect in Settings."
    );
  }

  if (res.status === 404 || res.status === 410) {
    return { deleted: true, alreadyGone: true };
  }

  if (!res.ok) {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Google Calendar could not remove this event right now."
    );
  }

  return { deleted: true, alreadyGone: false };
}

/** Lists upcoming events from the user's primary calendar for the next 14 days. */
export async function listUpcoming(
  input: CalendarAuthOptions & {
    userId: string;
    timeMin?: string;
    timeMax?: string;
    maxResults?: number;
  }
): Promise<CalendarEventRecord[]> {
  const { accessToken, store, fetchFn, nowMs } =
    await resolveCalendarAccessToken(input.userId, input);

  const timeMin = input.timeMin ?? new Date(nowMs).toISOString();
  const timeMax =
    input.timeMax ?? new Date(nowMs + FOURTEEN_DAYS_MS).toISOString();
  const maxResults = input.maxResults ?? 50;

  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(maxResults),
  });

  let res: Response;
  try {
    res = await fetchFn(`${GOOGLE_CALENDAR_EVENTS_URL}?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Could not reach Google Calendar right now."
    );
  }

  if (res.status === 401) {
    await markGoogleIntegrationRevoked(input.userId, store, nowMs);
    throw new CalendarError(
      "reconnect_required",
      412,
      "Google Calendar access was revoked or expired. Reconnect in Settings."
    );
  }

  if (!res.ok) {
    throw new CalendarError(
      "CALENDAR_API_FAILED",
      502,
      "Could not load upcoming events from Google Calendar."
    );
  }

  let data: { items?: RawGoogleCalendarEvent[] } = {};
  try {
    data = (await res.json()) as { items?: RawGoogleCalendarEvent[] };
  } catch {
    data = {};
  }

  return (data.items ?? []).map(normalizeGoogleEvent);
}
