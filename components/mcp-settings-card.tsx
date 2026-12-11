"use client";

import {
  ArrowsClockwise,
  BookOpen,
  Check,
  CheckCircle,
  Copy,
  Key,
  PaperPlaneTilt,
  Plus,
  Robot,
  ShieldCheck,
  TerminalWindow,
  Trash,
  Warning,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import type { EnrichedPendingSend } from "@/lib/mcp/agent-requests";
import {
  buildSetupPrompt,
  DEFAULT_MCP_ORIGIN,
} from "@/lib/mcp/setup-prompt";
import type {
  AgentMode,
  ApiTokenScope,
  SanitizedApiToken,
  UserSettings,
} from "@/lib/types";

interface McpSettingsCardProps {
  initialSettings: UserSettings;
  initialTokens: SanitizedApiToken[];
  initialRequests: EnrichedPendingSend[];
  onSettingsUpdated: (next: UserSettings) => void;
  onBanner: (
    banner: { type: "success" | "warning" | "error"; message: string } | null
  ) => void;
}

const ALL_SCOPES: Array<{
  id: ApiTokenScope;
  label: string;
  hint: string;
}> = [
  { id: "read", label: "read", hint: "Matches, profile, drafts, board, tasks" },
  { id: "draft", label: "draft", hint: "Create/edit drafts, facts, tasks, DNC" },
  { id: "send", label: "send", hint: "Request or send emails via Gmail" },
  { id: "calendar", label: "calendar", hint: "Sync tasks & read Calendar events" },
];

const subscribeNoop = () => () => {};

function formatDateLabel(iso: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function tokenStatusChipClass(status: SanitizedApiToken["status"]): string {
  if (status === "active") return "clay-chip-sage";
  if (status === "revoked") return "clay-chip-peach";
  return "clay-chip-butter";
}

function requestStatusChipClass(
  status: EnrichedPendingSend["status"]
): string {
  if (status === "sent") return "clay-chip-sage";
  if (status === "pending" || status === "approved") return "clay-chip-butter";
  return "clay-chip-peach";
}

export function McpSettingsCard({
  initialSettings,
  initialTokens,
  initialRequests,
  onSettingsUpdated,
  onBanner,
}: McpSettingsCardProps) {
  const [agentMode, setAgentMode] = useState<AgentMode>(
    initialSettings.agentMode
  );
  const [savingMode, setSavingMode] = useState(false);

  const [tokens, setTokens] = useState<SanitizedApiToken[]>(initialTokens);
  const [tokenName, setTokenName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiTokenScope[]>([
    "read",
    "draft",
  ]);
  const [expiresInDays, setExpiresInDays] = useState<"30" | "90" | "never">(
    "90"
  );
  const [creatingToken, setCreatingToken] = useState(false);
  const [busyTokenId, setBusyTokenId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const [revealedToken, setRevealedToken] = useState<{
    name: string;
    rawToken: string;
    action: "created" | "rotated";
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [includeNewToken, setIncludeNewToken] = useState(true);
  const [promptCopyState, setPromptCopyState] = useState<
    "idle" | "copied" | "fallback"
  >("idle");
  const promptPreRef = useRef<HTMLPreElement | null>(null);
  const promptCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const origin = useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin || DEFAULT_MCP_ORIGIN,
    () => DEFAULT_MCP_ORIGIN
  );

  const [requests, setRequests] =
    useState<EnrichedPendingSend[]>(initialRequests);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  const activeCount = tokens.filter((t) => t.status === "active").length;
  const pendingRequestsCount = requests.filter(
    (r) => r.status === "pending"
  ).length;
  const sessionRawToken = revealedToken?.rawToken ?? null;
  const setupPrompt = buildSetupPrompt({
    origin,
    token: sessionRawToken && includeNewToken ? sessionRawToken : undefined,
  });

  async function handleAgentModeChange(nextMode: AgentMode) {
    if (savingMode || nextMode === agentMode) return;
    setSavingMode(true);
    onBanner(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentMode: nextMode }),
      });
      const data = (await res.json()) as {
        settings?: UserSettings;
        error?: { message?: string };
      };
      if (!res.ok || !data.settings) {
        onBanner({
          type: "error",
          message: data.error?.message ?? "Could not update agent send mode.",
        });
        return;
      }
      setAgentMode(data.settings.agentMode);
      onSettingsUpdated(data.settings);
      onBanner({
        type: "success",
        message:
          data.settings.agentMode === "ask"
            ? "Agent send mode set to Ask me before each send."
            : "Agent send mode set to Auto-send within daily cap.",
      });
    } catch {
      onBanner({
        type: "error",
        message: "Could not update agent send mode right now.",
      });
    } finally {
      setSavingMode(false);
    }
  }

  function toggleScope(scope: ApiTokenScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    if (creatingToken || !tokenName.trim() || selectedScopes.length === 0) {
      return;
    }
    setCreatingToken(true);
    onBanner(null);
    try {
      const expiryValue =
        expiresInDays === "30" ? 30 : expiresInDays === "90" ? 90 : null;
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tokenName.trim(),
          scopes: selectedScopes,
          expiresInDays: expiryValue,
        }),
      });
      const data = (await res.json()) as {
        token?: SanitizedApiToken;
        rawToken?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.token || !data.rawToken) {
        onBanner({
          type: "error",
          message: data.error?.message ?? "Could not create API token.",
        });
        return;
      }
      setTokens((prev) => [data.token!, ...prev]);
      setTokenName("");
      setRevealedToken({
        name: data.token.name,
        rawToken: data.rawToken,
        action: "created",
      });
      setIncludeNewToken(true);
      setPromptCopyState("idle");
      setCopiedToken(false);
    } catch {
      onBanner({
        type: "error",
        message: "Could not create API token right now.",
      });
    } finally {
      setCreatingToken(false);
    }
  }

  async function handleRotateToken(tokenId: string) {
    if (busyTokenId) return;
    setBusyTokenId(tokenId);
    onBanner(null);
    try {
      const res = await fetch(
        `/api/tokens/${encodeURIComponent(tokenId)}/rotate`,
        { method: "POST" }
      );
      const data = (await res.json()) as {
        token?: SanitizedApiToken;
        rawToken?: string;
        revokedTokenId?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.token || !data.rawToken) {
        onBanner({
          type: "error",
          message: data.error?.message ?? "Could not rotate token.",
        });
        return;
      }
      const nowIso = new Date().toISOString();
      setTokens((prev) => [
        data.token!,
        ...prev.map((item) =>
          item.id === tokenId
            ? { ...item, status: "revoked" as const, revokedAt: nowIso }
            : item
        ),
      ]);
      setRevealedToken({
        name: data.token.name,
        rawToken: data.rawToken,
        action: "rotated",
      });
      setIncludeNewToken(true);
      setPromptCopyState("idle");
      setCopiedToken(false);
    } catch {
      onBanner({
        type: "error",
        message: "Could not rotate token right now.",
      });
    } finally {
      setBusyTokenId(null);
    }
  }

  async function handleRevokeToken(tokenId: string) {
    if (busyTokenId) return;
    setBusyTokenId(tokenId);
    onBanner(null);
    try {
      const res = await fetch(`/api/tokens/${encodeURIComponent(tokenId)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as {
        token?: SanitizedApiToken;
        error?: { message?: string };
      };
      if (!res.ok || !data.token) {
        onBanner({
          type: "error",
          message: data.error?.message ?? "Could not revoke token.",
        });
        return;
      }
      setTokens((prev) =>
        prev.map((item) => (item.id === tokenId ? data.token! : item))
      );
      setConfirmRevokeId(null);
      onBanner({
        type: "success",
        message: `Revoked token "${data.token.name}".`,
      });
    } catch {
      onBanner({
        type: "error",
        message: "Could not revoke token right now.",
      });
    } finally {
      setBusyTokenId(null);
    }
  }

  async function handleCopyRawToken() {
    if (!revealedToken) return;
    try {
      await navigator.clipboard.writeText(revealedToken.rawToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      onBanner({
        type: "error",
        message: "Clipboard permission denied. Copy the token manually.",
      });
    }
  }

  function selectSetupPromptText() {
    const el = promptPreRef.current;
    if (!el || typeof window === "undefined") return;
    el.focus();
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function handleCopySetupPrompt() {
    if (promptCopyTimerRef.current) {
      clearTimeout(promptCopyTimerRef.current);
      promptCopyTimerRef.current = null;
    }
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(setupPrompt);
      setPromptCopyState("copied");
      promptCopyTimerRef.current = setTimeout(() => {
        setPromptCopyState("idle");
        promptCopyTimerRef.current = null;
      }, 2000);
    } catch {
      selectSetupPromptText();
      setPromptCopyState("fallback");
    }
  }

  async function handleApproveRequest(id: string) {
    if (busyRequestId) return;
    setBusyRequestId(id);
    onBanner(null);
    try {
      const res = await fetch(
        `/api/agent-requests/${encodeURIComponent(id)}/approve`,
        { method: "POST" }
      );
      const data = (await res.json()) as {
        request?: EnrichedPendingSend;
        error?: { message?: string };
      };
      if (data.request) {
        setRequests((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, ...data.request! } : item
          )
        );
      }
      if (!res.ok) {
        onBanner({
          type: "error",
          message: data.error?.message ?? "Could not send approved request.",
        });
        return;
      }
      onBanner({
        type: "success",
        message: "Approved and sent email via Gmail.",
      });
    } catch {
      onBanner({
        type: "error",
        message: "Could not approve request right now.",
      });
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleRejectRequest(id: string) {
    if (busyRequestId) return;
    setBusyRequestId(id);
    onBanner(null);
    try {
      const res = await fetch(
        `/api/agent-requests/${encodeURIComponent(id)}/reject`,
        { method: "POST" }
      );
      const data = (await res.json()) as {
        request?: EnrichedPendingSend;
        error?: { message?: string };
      };
      if (!res.ok || !data.request) {
        onBanner({
          type: "error",
          message: data.error?.message ?? "Could not reject request.",
        });
        return;
      }
      setRequests((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, ...data.request! } : item
        )
      );
      onBanner({
        type: "success",
        message: "Agent send request rejected.",
      });
    } catch {
      onBanner({
        type: "error",
        message: "Could not reject request right now.",
      });
    } finally {
      setBusyRequestId(null);
    }
  }

  return (
    <section className="clay-card min-w-0 space-y-6 p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="clay-chip-lilac inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <Robot size={20} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight">
                AI agents (MCP)
              </h2>
              <span className="clay-pill px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                {activeCount} / 10 active tokens
              </span>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">
              Let Antigravity, Claude, Codex, or Gemini CLI manage matches,
              drafts, tasks, and outreach with scoped API tokens.
            </p>
          </div>
        </div>

        <Link
          href="/docs/mcp"
          className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
        >
          <BookOpen size={14} weight="bold" aria-hidden="true" />
          <span>MCP setup docs</span>
        </Link>
      </div>

      {/* Agent send mode */}
      <fieldset className="clay-inset space-y-3 p-4">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          Agent send mode
        </legend>

        <div className="grid gap-3 sm:grid-cols-2">
          <label
            className={`${
              agentMode === "ask" ? "clay-card-soft" : "clay-pill rounded-2xl!"
            } relative flex min-h-11 cursor-pointer items-start gap-3 p-3.5 text-xs has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--text-primary)]`}
          >
            <input
              type="radio"
              name="agentMode"
              value="ask"
              checked={agentMode === "ask"}
              disabled={savingMode}
              onChange={() => void handleAgentModeChange("ask")}
              className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span
              aria-hidden="true"
              className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[var(--text-primary)] ${
                agentMode === "ask" ? "bg-[var(--text-primary)]" : "bg-transparent"
              }`}
            >
              {agentMode === "ask" ? (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--bg-page)]" />
              ) : null}
            </span>
            <div className="space-y-1">
              <span className="block font-semibold text-[var(--text-primary)]">
                Ask me before each send (default)
              </span>
              <span className="block leading-relaxed text-[var(--text-muted)]">
                Every <code className="font-mono">send_email</code> tool call
                creates an approval request below before Gmail sends anything.
              </span>
            </div>
          </label>

          <label
            className={`${
              agentMode === "auto" ? "clay-card-soft" : "clay-pill rounded-2xl!"
            } relative flex min-h-11 cursor-pointer items-start gap-3 p-3.5 text-xs has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--text-primary)]`}
          >
            <input
              type="radio"
              name="agentMode"
              value="auto"
              checked={agentMode === "auto"}
              disabled={savingMode}
              onChange={() => void handleAgentModeChange("auto")}
              className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span
              aria-hidden="true"
              className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[var(--text-primary)] ${
                agentMode === "auto" ? "bg-[var(--text-primary)]" : "bg-transparent"
              }`}
            >
              {agentMode === "auto" ? (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--bg-page)]" />
              ) : null}
            </span>
            <div className="space-y-1">
              <span className="block font-semibold text-[var(--text-primary)]">
                Auto-send within daily cap
              </span>
              <span className="block leading-relaxed text-[var(--text-muted)]">
                Clients with a <code className="font-mono">send</code> token can
                send fact-checked drafts immediately up to your daily cap.
              </span>
            </div>
          </label>
        </div>

        <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
          <Warning
            size={14}
            weight="bold"
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          <span>
            {agentMode === "auto"
              ? "Auto-send is active: AI clients with send permission will dispatch Gmail messages immediately without per-email approval (DNC, fact-check, and daily cap still apply)."
              : "Ask mode keeps you in control: AI agents can draft and queue messages, while only you can approve or reject sending."}
          </span>
        </p>
      </fieldset>

      {/* Copy-once token modal */}
      {revealedToken ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="revealed-token-title"
          className="clay-card-soft space-y-3 border-2 border-[var(--text-primary)] p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h3
                id="revealed-token-title"
                className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]"
              >
                <ShieldCheck size={16} weight="bold" aria-hidden="true" />
                <span>
                  Token {revealedToken.action}: {revealedToken.name}
                </span>
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Copy this token now. For your security, it will never be shown
                again.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRevealedToken(null)}
              aria-label="Close token modal"
              className="clay-btn-secondary clay-focus inline-flex h-10 w-10 items-center justify-center p-0 sm:h-8 sm:w-8"
            >
              <X size={14} weight="bold" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="clay-inset min-w-0 flex-1 overflow-x-auto px-3.5 py-2.5 font-mono text-xs text-[var(--text-primary)]">
              {revealedToken.rawToken}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyRawToken()}
              className="clay-btn-primary clay-focus inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10"
            >
              {copiedToken ? (
                <>
                  <Check size={14} weight="bold" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={14} weight="bold" aria-hidden="true" />
                  <span>Copy token</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : null}

      {/* API tokens */}
      <div className="space-y-4 border-t border-[var(--border-clay)] pt-5">
        <div className="flex items-center gap-2">
          <Key size={16} weight="bold" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            API tokens
          </h3>
        </div>

        <form
          onSubmit={(e) => void handleCreateToken(e)}
          className="clay-inset space-y-3 p-4"
        >
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <input
              type="text"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="Token name (e.g. Claude Code, Antigravity)"
              aria-label="Token name"
              maxLength={80}
              className="clay-card-soft clay-focus min-h-11 min-w-0 flex-1 rounded-xl! px-3.5 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] sm:min-h-10 sm:text-xs"
            />
            <select
              value={expiresInDays}
              onChange={(e) =>
                setExpiresInDays(e.target.value as "30" | "90" | "never")
              }
              aria-label="Token expiration"
              className="clay-card-soft clay-focus min-h-11 rounded-xl! px-3 py-2 text-base font-medium text-[var(--text-primary)] sm:min-h-10 sm:text-xs"
            >
              <option value="30">Expires in 30 days</option>
              <option value="90">Expires in 90 days</option>
              <option value="never">Never expires</option>
            </select>
            <button
              type="submit"
              disabled={
                creatingToken ||
                !tokenName.trim() ||
                selectedScopes.length === 0 ||
                activeCount >= 10
              }
              className="clay-btn-primary clay-focus inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
            >
              <Plus size={14} weight="bold" aria-hidden="true" />
              <span>{creatingToken ? "Creating..." : "Create token"}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {ALL_SCOPES.map((scope) => {
              const checked = selectedScopes.includes(scope.id);
              return (
                <label
                  key={scope.id}
                  title={scope.hint}
                  className={`${
                    checked
                      ? "clay-chip-sage"
                      : "clay-pill text-[var(--text-secondary)]"
                  } relative inline-flex min-h-11 cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--text-primary)] sm:min-h-8 sm:gap-1.5 sm:px-3 sm:py-1`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleScope(scope.id)}
                    className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-current ${
                      checked ? "bg-[var(--text-primary)] text-[var(--bg-page)]" : ""
                    }`}
                  >
                    {checked ? <Check size={10} weight="bold" /> : null}
                  </span>
                  <span className="font-mono">{scope.label}</span>
                </label>
              );
            })}
          </div>
        </form>

        {tokens.length === 0 ? (
          <p className="clay-inset px-4 py-3 text-xs text-[var(--text-muted)]">
            No API tokens yet. Create one above to connect an AI client.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {tokens.map((tok) => {
              const isBusy = busyTokenId === tok.id;
              return (
                <li
                  key={tok.id}
                  className="clay-card-soft flex flex-col gap-3 p-4 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {tok.name}
                      </span>
                      <code className="clay-pill px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                        {tok.prefix}...
                      </code>
                      <span
                        className={`${tokenStatusChipClass(tok.status)} px-2 py-0.5 text-[10px] font-semibold uppercase`}
                      >
                        {tok.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {tok.scopes.map((scope) => (
                        <span
                          key={scope}
                          className="clay-pill px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                        >
                          {scope}
                        </span>
                      ))}
                    </div>

                    <p className="text-[11px] text-[var(--text-muted)]">
                      Created {formatDateLabel(tok.createdAt)} · Last used{" "}
                      {formatDateLabel(tok.lastUsedAt)} · Expires{" "}
                      {formatDateLabel(tok.expiresAt)}
                    </p>
                  </div>

                  {tok.status !== "revoked" ? (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRotateToken(tok.id)}
                        className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:py-1.5"
                      >
                        <ArrowsClockwise
                          size={12}
                          weight="bold"
                          aria-hidden="true"
                        />
                        <span>Rotate</span>
                      </button>

                      {confirmRevokeId === tok.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRevokeToken(tok.id)}
                            className="clay-chip-peach clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-[11px] font-semibold disabled:opacity-50 sm:min-h-8 sm:py-1.5"
                          >
                            <span>Confirm revoke</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmRevokeId(null)}
                            className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center px-3 py-2 text-[11px] font-semibold sm:min-h-8 sm:px-2.5 sm:py-1.5"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmRevokeId(tok.id)}
                          className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:py-1.5"
                        >
                          <Trash size={12} weight="bold" aria-hidden="true" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Agent setup prompt */}
      <div className="min-w-0 space-y-3 border-t border-[var(--border-clay)] pt-5">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <TerminalWindow size={16} weight="bold" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Agent setup prompt
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Paste into Cursor, Claude, ChatGPT, Codex, or Antigravity so your
              agent adds Overlap MCP, runs connection checks, and follows
              grounded outreach rules.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleCopySetupPrompt()}
            className="clay-btn-primary clay-focus inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold sm:min-h-10 sm:py-2"
          >
            {promptCopyState === "copied" ? (
              <>
                <Check size={14} weight="bold" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={14} weight="bold" aria-hidden="true" />
                <span>Copy setup prompt</span>
              </>
            )}
          </button>
        </div>

        {sessionRawToken ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="clay-pill relative inline-flex min-h-10 cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={includeNewToken}
                onChange={(e) => {
                  setIncludeNewToken(e.target.checked);
                  setPromptCopyState("idle");
                }}
                className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              <span
                aria-hidden="true"
                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-current ${
                  includeNewToken
                    ? "bg-[var(--text-primary)] text-[var(--bg-page)]"
                    : ""
                }`}
              >
                {includeNewToken ? <Check size={10} weight="bold" /> : null}
              </span>
              <span>Include my new token</span>
            </label>
          </div>
        ) : null}

        <div aria-live="polite" className="min-w-0">
          {promptCopyState === "copied" ? (
            <span className="sr-only">Copied</span>
          ) : promptCopyState === "fallback" ? (
            <p className="clay-chip-butter inline-flex max-w-full items-center gap-1.5 rounded-2xl! px-3 py-2 text-xs font-medium">
              Clipboard access is blocked. Prompt text is selected below — press
              Ctrl+C or Cmd+C to copy.
            </p>
          ) : null}
        </div>

        <pre
          ref={promptPreRef}
          tabIndex={0}
          aria-label="Agent setup prompt"
          className="clay-inset clay-focus max-h-72 w-full min-w-0 max-w-full overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-3.5 font-mono text-xs leading-relaxed text-[var(--text-primary)]"
        >
          {setupPrompt}
        </pre>
      </div>

      {/* Agent send requests */}
      <div
        id="agent-requests"
        className="space-y-3 border-t border-[var(--border-clay)] pt-5 scroll-mt-24"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PaperPlaneTilt size={16} weight="bold" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Agent requests
            </h3>
            {pendingRequestsCount > 0 ? (
              <span className="clay-chip-butter px-2.5 py-0.5 text-[11px] font-semibold">
                {pendingRequestsCount} pending
              </span>
            ) : null}
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Review outbound emails requested by AI agents in Ask mode.
          </p>
        </div>

        {requests.length === 0 ? (
          <p className="clay-inset px-4 py-3 text-xs text-[var(--text-muted)]">
            No pending or recent agent send requests.
          </p>
        ) : (
          <ul className="space-y-3">
            {requests.map((req) => {
              const isBusy = busyRequestId === req.id;
              return (
                <li
                  key={req.id}
                  className="clay-card-soft space-y-3 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`${requestStatusChipClass(req.status)} px-2 py-0.5 text-[10px] font-semibold uppercase`}
                        >
                          {req.status}
                        </span>
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          To: {req.to}
                        </span>
                        {req.personName ? (
                          <span className="text-[var(--text-muted)]">
                            · {req.personName}
                            {req.companyName ? ` (${req.companyName})` : ""}
                          </span>
                        ) : null}
                      </div>
                      <p className="font-semibold text-[var(--text-primary)]">
                        Subject: {req.subject}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Requested {formatDateLabel(req.createdAt)}
                        {req.errorMessage ? ` · ${req.errorMessage}` : ""}
                      </p>
                    </div>

                    {req.status === "pending" ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApproveRequest(req.id)}
                          className="clay-btn-primary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                        >
                          <CheckCircle
                            size={14}
                            weight="bold"
                            aria-hidden="true"
                          />
                          <span>{isBusy ? "Sending..." : "Approve & send"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRejectRequest(req.id)}
                          className="clay-btn-secondary clay-focus inline-flex min-h-10 cursor-pointer items-center gap-1 px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:py-1.5"
                        >
                          <X size={13} weight="bold" aria-hidden="true" />
                          <span>Reject</span>
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {req.body ? (
                    <pre className="clay-inset max-h-48 overflow-y-auto whitespace-pre-wrap p-3 font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                      {req.body}
                    </pre>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
