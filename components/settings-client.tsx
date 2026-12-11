"use client";

import {
  CalendarBlank,
  CheckCircle,
  EnvelopeSimple,
  LinkBreak,
  PlugsConnected,
  Plus,
  Prohibit,
  ShieldCheck,
  Trash,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import { useState } from "react";
import { McpSettingsCard } from "@/components/mcp-settings-card";
import type { EnrichedPendingSend } from "@/lib/mcp/agent-requests";
import type {
  DoNotContactEntry,
  SanitizedApiToken,
  UserSettings,
} from "@/lib/types";

export interface SanitizedIntegration {
  provider: "google";
  status: "connected" | "revoked";
  googleEmail: string | null;
  grantedScopes: string[];
  gmailConnected: boolean;
  calendarConnected: boolean;
  updatedAt: string;
}

interface SettingsClientProps {
  userEmail: string | null;
  initialSettings: UserSettings;
  initialIntegration: SanitizedIntegration | null;
  googleConfigured: boolean;
  gmailDailyCap: number;
  sentTodayCount: number;
  resetAt: string;
  initialDncEntries: DoNotContactEntry[];
  initialApiTokens: SanitizedApiToken[];
  initialPendingSends: EnrichedPendingSend[];
  oauthBanner: {
    type: "success" | "warning" | "error";
    message: string;
  } | null;
}

function formatScopeLabel(scope: string): string {
  if (scope.endsWith("/gmail.send")) return "gmail.send";
  if (scope.endsWith("/gmail.metadata")) return "gmail.metadata";
  if (scope.endsWith("/calendar.events")) return "calendar.events";
  if (scope.endsWith("/userinfo.email")) return "email";
  return scope;
}

function formatResetTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "midnight IST";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function SettingsClient({
  userEmail,
  initialSettings,
  initialIntegration,
  googleConfigured,
  gmailDailyCap,
  sentTodayCount,
  resetAt,
  initialDncEntries,
  initialApiTokens,
  initialPendingSends,
  oauthBanner,
}: SettingsClientProps) {
  const [settings, setSettings] = useState<UserSettings>(initialSettings);
  const [integration, setIntegration] = useState<SanitizedIntegration | null>(
    initialIntegration
  );
  const [dncEntries, setDncEntries] =
    useState<DoNotContactEntry[]>(initialDncEntries);

  const [disconnecting, setDisconnecting] = useState(false);
  const [savingTracking, setSavingTracking] = useState(false);
  const [savingAutoCalendar, setSavingAutoCalendar] = useState(false);
  const [dncInput, setDncInput] = useState("");
  const [dncReason, setDncReason] = useState("");
  const [addingDnc, setAddingDnc] = useState(false);
  const [removingDncId, setRemovingDncId] = useState<string | null>(null);

  const [banner, setBanner] = useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(oauthBanner);

  const hasEmailMismatch = Boolean(
    integration?.googleEmail &&
      userEmail &&
      integration.googleEmail.toLowerCase() !== userEmail.trim().toLowerCase()
  );

  async function handleDisconnect(feature: "gmail" | "calendar" = "gmail") {
    if (disconnecting) return;
    setDisconnecting(true);
    setBanner(null);
    try {
      const res = await fetch("/api/integrations/google/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feature }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        setBanner({
          type: "error",
          message:
            data.error?.message ?? "Could not disconnect Google integration.",
        });
        return;
      }
      setIntegration(null);
      setBanner({
        type: "success",
        message: "Google connection disconnected and stored tokens removed.",
      });
    } catch {
      setBanner({
        type: "error",
        message: "Could not disconnect Google integration right now.",
      });
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleToggleAutoCalendar() {
    if (savingAutoCalendar) return;
    const nextValue = !settings.autoCalendar;
    setSavingAutoCalendar(true);
    setBanner(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoCalendar: nextValue }),
      });
      const data = (await res.json()) as {
        settings?: UserSettings;
        error?: { message?: string };
      };
      if (!res.ok || !data.settings) {
        setBanner({
          type: "error",
          message:
            data.error?.message ?? "Could not update auto-calendar setting.",
        });
        return;
      }
      setSettings(data.settings);
      setBanner({
        type: "success",
        message: data.settings.autoCalendar
          ? "Auto-add follow-up tasks to Google Calendar enabled."
          : "Auto-add follow-up tasks to Google Calendar turned off.",
      });
    } catch {
      setBanner({
        type: "error",
        message: "Could not update auto-calendar setting right now.",
      });
    } finally {
      setSavingAutoCalendar(false);
    }
  }

  async function handleToggleOpenTracking() {
    if (savingTracking) return;
    const nextValue = !settings.openTracking;
    setSavingTracking(true);
    setBanner(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openTracking: nextValue }),
      });
      const data = (await res.json()) as {
        settings?: UserSettings;
        error?: { message?: string };
      };
      if (!res.ok || !data.settings) {
        setBanner({
          type: "error",
          message: data.error?.message ?? "Could not update open tracking.",
        });
        return;
      }
      setSettings(data.settings);
      setBanner({
        type: "success",
        message: data.settings.openTracking
          ? "Open tracking enabled for future Gmail sends."
          : "Open tracking turned off.",
      });
    } catch {
      setBanner({
        type: "error",
        message: "Could not update open tracking right now.",
      });
    } finally {
      setSavingTracking(false);
    }
  }

  async function handleAddDnc(e: React.FormEvent) {
    e.preventDefault();
    if (addingDnc || !dncInput.trim()) return;
    setAddingDnc(true);
    setBanner(null);
    try {
      const res = await fetch("/api/dnc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entry: dncInput.trim(),
          reason: dncReason.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        entry?: DoNotContactEntry;
        error?: { message?: string };
      };
      if (!res.ok || !data.entry) {
        setBanner({
          type: "error",
          message: data.error?.message ?? "Could not add do-not-contact rule.",
        });
        return;
      }
      setDncEntries((prev) => {
        const filtered = prev.filter((item) => item.id !== data.entry!.id);
        return [data.entry!, ...filtered];
      });
      setDncInput("");
      setDncReason("");
      setBanner({
        type: "success",
        message: `Blocked ${data.entry.entry}.`,
      });
    } catch {
      setBanner({
        type: "error",
        message: "Could not save do-not-contact rule.",
      });
    } finally {
      setAddingDnc(false);
    }
  }

  async function handleRemoveDnc(id: string) {
    if (removingDncId) return;
    setRemovingDncId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/dnc/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        setBanner({
          type: "error",
          message: data.error?.message ?? "Could not remove entry.",
        });
        return;
      }
      setDncEntries((prev) => prev.filter((item) => item.id !== id));
    } catch {
      setBanner({
        type: "error",
        message: "Could not remove do-not-contact entry.",
      });
    } finally {
      setRemovingDncId(null);
    }
  }

  return (
    <div className="space-y-6">
      {banner ? (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          aria-live="polite"
          className={`${
            banner.type === "success"
              ? "clay-chip-sage"
              : banner.type === "warning"
                ? "clay-chip-butter"
                : "clay-chip-peach"
          } flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-medium`}
        >
          {banner.type === "success" ? (
            <CheckCircle size={16} weight="bold" aria-hidden="true" />
          ) : banner.type === "warning" ? (
            <Warning size={16} weight="bold" aria-hidden="true" />
          ) : (
            <WarningCircle size={16} weight="bold" aria-hidden="true" />
          )}
          <span>{banner.message}</span>
        </div>
      ) : null}

      {/* 1. Integrations card (Gmail) */}
      <section className="clay-card space-y-4 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="clay-chip-lilac inline-flex h-10 w-10 shrink-0 items-center justify-center">
              <EnvelopeSimple size={20} weight="duotone" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight">Gmail</h2>
                <span
                  className={`${
                    integration?.gmailConnected
                      ? "clay-chip-sage"
                      : integration?.status === "revoked"
                        ? "clay-chip-peach"
                        : "clay-pill text-[var(--text-secondary)]"
                  } px-2.5 py-0.5 text-[11px] font-semibold`}
                >
                  {integration?.gmailConnected
                    ? "Connected"
                    : integration?.status === "revoked"
                      ? "Reconnect needed"
                      : "Not connected"}
                </span>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">
                Send personalized emails directly from your Gmail account and
                sync founder replies on your board.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {integration?.gmailConnected ? (
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => void handleDisconnect("gmail")}
                className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10 sm:py-2"
              >
                <LinkBreak size={14} weight="bold" aria-hidden="true" />
                <span>{disconnecting ? "Disconnecting..." : "Disconnect"}</span>
              </button>
            ) : googleConfigured ? (
              <a
                href="/api/integrations/google/connect?feature=gmail"
                className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-1.5 px-5 py-2.5 text-xs font-semibold sm:min-h-10"
              >
                <PlugsConnected size={15} weight="bold" aria-hidden="true" />
                <span>
                  {integration?.status === "revoked"
                    ? "Reconnect Gmail"
                    : "Connect Gmail"}
                </span>
              </a>
            ) : (
              <span className="clay-pill px-3.5 py-2 text-xs text-[var(--text-muted)]">
                Google OAuth not configured
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-[var(--border-clay)] pt-5">
          <div className="flex items-start gap-3">
            <span className="clay-chip-sky inline-flex h-10 w-10 shrink-0 items-center justify-center">
              <CalendarBlank size={20} weight="duotone" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight">
                  Google Calendar
                </h2>
                <span
                  className={`${
                    integration?.calendarConnected
                      ? "clay-chip-sage"
                      : integration?.status === "revoked"
                        ? "clay-chip-peach"
                        : "clay-pill text-[var(--text-secondary)]"
                  } px-2.5 py-0.5 text-[11px] font-semibold`}
                >
                  {integration?.calendarConnected
                    ? "Connected"
                    : integration?.status === "revoked"
                      ? "Reconnect needed"
                      : "Not connected"}
                </span>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">
                Add 15-minute Day-3 and Day-7 follow-up reminders at 10:00 IST
                and view your next 14 days on Tasks.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {integration?.calendarConnected ? (
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => void handleDisconnect("calendar")}
                className="clay-btn-secondary clay-focus inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10 sm:py-2"
              >
                <LinkBreak size={14} weight="bold" aria-hidden="true" />
                <span>{disconnecting ? "Disconnecting..." : "Disconnect"}</span>
              </button>
            ) : googleConfigured ? (
              <a
                href="/api/integrations/google/connect?feature=calendar"
                className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-5 py-2.5 text-xs font-semibold sm:min-h-10"
              >
                <PlugsConnected size={15} weight="bold" aria-hidden="true" />
                <span>
                  {integration?.status === "revoked"
                    ? "Reconnect Calendar"
                    : "Connect Calendar"}
                </span>
              </a>
            ) : (
              <span className="clay-pill px-3.5 py-2 text-xs text-[var(--text-muted)]">
                Google OAuth not configured
              </span>
            )}
          </div>
        </div>

        <div className="clay-inset flex items-start justify-between gap-4 p-4">
          <div className="space-y-1">
            <label
              htmlFor="auto-calendar-toggle"
              className="block text-sm font-semibold text-[var(--text-primary)]"
            >
              Auto-add follow-up tasks to Calendar
            </label>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Off by default. When on, moving a draft to Sent automatically adds
              its Day-3 and Day-7 follow-up reminders to your primary Google
              Calendar.
            </p>
          </div>
          <button
            id="auto-calendar-toggle"
            type="button"
            role="switch"
            aria-checked={settings.autoCalendar}
            disabled={savingAutoCalendar}
            onClick={() => void handleToggleAutoCalendar()}
            className={`${
              settings.autoCalendar
                ? "clay-chip-sage"
                : "clay-pill text-[var(--text-secondary)]"
            } clay-focus min-h-10 min-w-14 shrink-0 cursor-pointer px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5`}
          >
            {savingAutoCalendar
              ? "Saving..."
              : settings.autoCalendar
                ? "On"
                : "Off"}
          </button>
        </div>

        {integration ? (
          <div className="clay-inset space-y-2.5 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Connected email</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {integration.googleEmail ?? "Unknown"}
              </span>
            </div>

            {integration.grantedScopes.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Scopes</span>
                <div className="flex flex-wrap gap-1.5">
                  {integration.grantedScopes.map((scope) => (
                    <span
                      key={scope}
                      className="clay-pill px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                    >
                      {formatScopeLabel(scope)}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {hasEmailMismatch ? (
              <p className="clay-chip-butter flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-medium">
                <Warning size={13} weight="bold" aria-hidden="true" />
                <span>
                  Connected Gmail ({integration.googleEmail}) differs from your
                  Overlap sign-in email ({userEmail}). Outbound messages will
                  send from {integration.googleEmail}.
                </span>
              </p>
            ) : null}
          </div>
        ) : (
          <p className="clay-inset px-4 py-3 text-xs text-[var(--text-muted)]">
            {googleConfigured
              ? "Connecting Gmail requests send and thread-metadata permissions separately from sign-in. Tokens are encrypted at rest."
              : "Set AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, and AUTH_SECRET to enable Gmail integration."}
          </p>
        )}
      </section>

      {/* 2. Sending card */}
      <section className="clay-card space-y-4 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="clay-chip-sky inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <ShieldCheck size={20} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">Sending</h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Daily outbound limits and optional open tracking preferences.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="clay-inset space-y-1.5 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Daily cap (Asia/Kolkata)
            </p>
            <p className="font-mono text-lg font-semibold text-[var(--text-primary)]">
              {sentTodayCount} / {gmailDailyCap} today
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Resets {formatResetTime(resetAt)} IST.
            </p>
          </div>

          <div className="clay-inset flex items-start justify-between gap-4 p-4">
            <div className="space-y-1">
              <label
                htmlFor="open-tracking-toggle"
                className="block text-sm font-semibold text-[var(--text-primary)]"
              >
                Open tracking
              </label>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                Off by default. Adds a tiny 1x1 image to HTML emails sent from
                Gmail. Gmail image proxies and privacy settings make open counts
                approximate.
              </p>
            </div>
            <button
              id="open-tracking-toggle"
              type="button"
              role="switch"
              aria-checked={settings.openTracking}
              disabled={savingTracking}
              onClick={() => void handleToggleOpenTracking()}
              className={`${
                settings.openTracking
                  ? "clay-chip-sage"
                  : "clay-pill text-[var(--text-secondary)]"
              } clay-focus min-h-10 min-w-14 shrink-0 cursor-pointer px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5`}
            >
              {savingTracking
                ? "Saving..."
                : settings.openTracking
                  ? "On"
                  : "Off"}
            </button>
          </div>
        </div>
      </section>

      {/* 3. Do-not-contact card */}
      <section className="clay-card space-y-4 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="clay-chip-peach inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <Prohibit size={20} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              Do-not-contact list
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Block specific emails or whole domains (for example,{" "}
              <span className="font-mono">@company.com</span>) from Gmail sends.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleAddDnc(e)}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={dncInput}
            onChange={(e) => setDncInput(e.target.value)}
            placeholder="founder@company.com or @company.com"
            aria-label="Email or @domain to block"
            className="clay-inset clay-focus min-h-11 min-w-0 flex-1 px-4 py-2.5 font-mono text-base text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] sm:min-h-10 sm:text-xs"
          />
          <input
            type="text"
            value={dncReason}
            onChange={(e) => setDncReason(e.target.value)}
            placeholder="Optional note (e.g. asked not to follow up)"
            aria-label="Optional reason"
            className="clay-inset clay-focus min-h-11 min-w-0 flex-1 px-4 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:min-h-10 sm:text-xs"
          />
          <button
            type="submit"
            disabled={addingDnc || !dncInput.trim()}
            className="clay-btn-secondary clay-focus inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            <span>{addingDnc ? "Adding..." : "Add rule"}</span>
          </button>
        </form>

        {dncEntries.length === 0 ? (
          <p className="clay-inset px-4 py-3 text-xs text-[var(--text-muted)]">
            No blocked addresses or domains yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {dncEntries.map((item) => (
              <li
                key={item.id}
                className="clay-card-soft flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="clay-pill px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                    {item.kind}
                  </span>
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    {item.entry}
                  </span>
                  {item.reason ? (
                    <span className="text-[var(--text-muted)]">
                      · {item.reason}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={removingDncId === item.id}
                  onClick={() => void handleRemoveDnc(item.id)}
                  aria-label={`Remove ${item.entry} from do-not-contact list`}
                  className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                >
                  <Trash size={12} weight="bold" aria-hidden="true" />
                  <span>
                    {removingDncId === item.id ? "Removing..." : "Remove"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 4. AI agents (MCP) card */}
      <McpSettingsCard
        initialSettings={settings}
        initialTokens={initialApiTokens}
        initialRequests={initialPendingSends}
        onSettingsUpdated={setSettings}
        onBanner={setBanner}
      />
    </div>
  );
}
