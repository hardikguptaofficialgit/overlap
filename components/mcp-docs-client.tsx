"use client";

import { Check, Copy, Globe, Key, TerminalWindow } from "@phosphor-icons/react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

interface McpDocsClientProps {
  initialOrigin: string;
}

function CopySnippetBlock({
  id,
  label,
  code,
  wrap = false,
}: {
  id: string;
  label: string;
  code: string;
  wrap?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in non-secure contexts
    }
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words text-xs font-semibold text-[var(--text-primary)]">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copy ${label}`}
          data-copy-target={id}
          className="clay-btn-secondary clay-focus inline-flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
        >
          {copied ? (
            <>
              <Check size={13} weight="bold" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy size={13} weight="bold" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="clay-inset max-w-full overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
        <code className={wrap ? "break-all whitespace-pre-wrap" : ""}>
          {code}
        </code>
      </pre>
    </div>
  );
}

const subscribeNoop = () => () => {};

export function McpDocsClient({ initialOrigin }: McpDocsClientProps) {
  const origin = useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => initialOrigin
  );

  const mcpUrl = `${origin}/api/mcp`;

  const clients: Array<{
    id: string;
    name: string;
    subtitle: string;
    badge?: string;
    snippets: Array<{ id: string; label: string; code: string }>;
    note?: string;
  }> = [
    {
      id: "antigravity",
      name: "Antigravity",
      subtitle: "CLI command or mcp_config.json",
      snippets: [
        {
          id: "antigravity-cli",
          label: "Antigravity CLI",
          code: `agy mcp add --header "Authorization: Bearer <token>" overlap ${mcpUrl}`,
        },
        {
          id: "antigravity-json",
          label: "mcp_config.json",
          code: JSON.stringify(
            {
              mcpServers: {
                overlap: {
                  serverUrl: mcpUrl,
                  headers: {
                    Authorization: "Bearer <token>",
                  },
                },
              },
            },
            null,
            2
          ),
        },
      ],
    },
    {
      id: "claude-code",
      name: "Claude Code",
      subtitle: "HTTP transport via Claude CLI",
      snippets: [
        {
          id: "claude-code-cli",
          label: "Claude Code CLI",
          code: `claude mcp add --transport http overlap ${mcpUrl} --header "Authorization: Bearer <token>"`,
        },
      ],
    },
    {
      id: "claude-desktop",
      name: "Claude Desktop",
      subtitle: "mcp-remote stdio bridge in claude_desktop_config.json",
      snippets: [
        {
          id: "claude-desktop-json",
          label: "claude_desktop_config.json",
          code: JSON.stringify(
            {
              mcpServers: {
                overlap: {
                  command: "npx",
                  args: [
                    "-y",
                    "mcp-remote",
                    mcpUrl,
                    "--header",
                    "Authorization: Bearer <token>",
                  ],
                },
              },
            },
            null,
            2
          ),
        },
      ],
    },
    {
      id: "codex",
      name: "Codex",
      subtitle: "~/.codex/config.toml",
      snippets: [
        {
          id: "codex-toml",
          label: "~/.codex/config.toml",
          code: `[mcp_servers.overlap]\nurl = "${mcpUrl}"\nbearer_token_env_var = "OVERLAP_MCP_TOKEN"`,
        },
      ],
      note: "Export OVERLAP_MCP_TOKEN=ovl_... in your shell before starting Codex.",
    },
    {
      id: "gemini-cli",
      name: "Gemini CLI",
      subtitle: "~/.gemini/settings.json",
      snippets: [
        {
          id: "gemini-json",
          label: "~/.gemini/settings.json",
          code: JSON.stringify(
            {
              mcpServers: {
                overlap: {
                  httpUrl: mcpUrl,
                  headers: {
                    Authorization: "Bearer <token>",
                  },
                },
              },
            },
            null,
            2
          ),
        },
      ],
    },
    {
      id: "chatgpt",
      name: "ChatGPT",
      subtitle: "Developer mode connector",
      badge: "Needs OAuth (coming soon)",
      snippets: [
        {
          id: "chatgpt-url",
          label: "Connector URL",
          code: mcpUrl,
        },
      ],
      note: "ChatGPT developer mode connectors currently require OAuth or no-auth. Overlap uses per-user Bearer tokens today; OAuth connector support is marked as coming soon.",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Server URL & Token setup */}
      <section className="clay-card space-y-4 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="clay-chip-sky inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <Globe size={20} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              Server endpoint
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Streamable HTTP MCP endpoint supporting JSON responses and SSE
              streaming.
            </p>
          </div>
        </div>

        <CopySnippetBlock
          id="server-url"
          label="MCP Server URL"
          code={mcpUrl}
          wrap
        />

        <div className="clay-inset space-y-2 p-4 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
            <Key size={14} weight="bold" aria-hidden="true" />
            <span>How to create a token</span>
          </div>
          <ol className="list-decimal space-y-1 pl-5 leading-relaxed">
            <li>
              Sign in and open{" "}
              <Link
                href="/settings"
                className="clay-focus inline-flex min-h-10 items-center font-semibold text-[var(--text-primary)] underline underline-offset-4"
              >
                Settings &gt; AI agents (MCP)
              </Link>
              .
            </li>
            <li>
              Enter a token name, pick scopes (
              <code className="font-mono">read</code>,{" "}
              <code className="font-mono">draft</code>,{" "}
              <code className="font-mono">send</code>,{" "}
              <code className="font-mono">calendar</code>), and choose an
              expiration.
            </li>
            <li>
              Copy the <code className="font-mono">ovl_...</code> token once and
              replace <code className="font-mono">&lt;token&gt;</code> in your
              client configuration below.
            </li>
          </ol>
        </div>
      </section>

      {/* Client configs */}
      <section className="clay-card space-y-5 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="clay-chip-lilac inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <TerminalWindow size={20} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              Client configurations
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Copy the setup block for your AI client and insert your token.
            </p>
          </div>
        </div>

        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          {clients.map((client) => (
            <div
              key={client.id}
              className="clay-card-soft min-w-0 flex flex-col gap-3 p-4 sm:p-5"
            >
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {client.name}
                  </h3>
                  <p className="break-words text-xs text-[var(--text-muted)]">
                    {client.subtitle}
                  </p>
                </div>
                {client.badge ? (
                  <span className="clay-chip-butter px-2.5 py-0.5 text-[10px] font-semibold">
                    {client.badge}
                  </span>
                ) : null}
              </div>

              {client.snippets.map((snippet) => (
                <CopySnippetBlock
                  key={snippet.id}
                  id={snippet.id}
                  label={snippet.label}
                  code={snippet.code}
                />
              ))}

              {client.note ? (
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  {client.note}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
