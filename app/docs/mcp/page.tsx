import { ArrowLeft, Robot, ShieldCheck, Wrench } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LegalLinks } from "@/components/legal-links";
import { McpDocsClient } from "@/components/mcp-docs-client";
import { MCP_TOOL_DEFINITIONS } from "@/lib/mcp/tools";

export const metadata: Metadata = {
  title: "MCP Docs",
  description:
    "Connect Antigravity, Claude, Codex, Gemini CLI, and other MCP clients to Overlap.",
};

function scopeChipClass(scope: string): string {
  if (scope === "read") return "clay-chip-sage";
  if (scope === "draft") return "clay-chip-lilac";
  if (scope === "send") return "clay-chip-peach";
  return "clay-chip-sky";
}

async function McpDocsOriginSection() {
  await connection();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");
  const initialOrigin = `${proto}://${host}`;
  return <McpDocsClient initialOrigin={initialOrigin} />;
}

export default function McpDocsPage() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="clay-btn-secondary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold"
        >
          <ArrowLeft size={14} weight="bold" aria-hidden="true" />
          <span>Back</span>
        </Link>

        <Link
          href="/settings"
          className="clay-btn-primary clay-focus inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-semibold"
        >
          <span>Open Settings</span>
        </Link>
      </div>

      <article className="clay-card space-y-4 p-6 sm:p-8">
        <span className="clay-chip-lilac inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold">
          <Robot size={14} weight="bold" aria-hidden="true" />
          <span>Model Context Protocol</span>
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">
          Overlap MCP Server
        </h1>
        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          Overlap exposes your workspace over the standard Streamable HTTP MCP
          protocol so AI clients can inspect matches, draft fact-checked cold
          emails, manage follow-up tasks, sync replies, and queue or send
          outreach with your Gmail safeguards enforced on every call.
        </p>
      </article>

      <Suspense
        fallback={
          <div className="clay-card p-6 text-xs text-[var(--text-muted)]">
            Loading endpoint details...
          </div>
        }
      >
        <McpDocsOriginSection />
      </Suspense>

      {/* Tool registry table */}
      <section className="clay-card space-y-4 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="clay-chip-sage inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <Wrench size={20} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              Available tools ({MCP_TOOL_DEFINITIONS.length})
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Generated directly from the Overlap MCP tool registry. Every tool
              scopes reads and writes to the authenticated token owner.
            </p>
          </div>
        </div>

        <div className="space-y-3 md:hidden">
          {MCP_TOOL_DEFINITIONS.map((tool) => (
            <div
              key={tool.name}
              className="clay-card-soft min-w-0 space-y-2 p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="break-all font-mono font-semibold text-[var(--text-primary)]">
                  {tool.name}
                </span>
                <span
                  className={`${scopeChipClass(tool.scope)} shrink-0 px-2.5 py-0.5 font-mono text-[10px] font-semibold`}
                >
                  {tool.scope}
                </span>
              </div>
              <p className="break-words font-mono text-[11px] text-[var(--text-secondary)]">
                {tool.paramsSummary}
              </p>
              <p className="leading-relaxed text-[var(--text-secondary)]">
                {tool.description}
              </p>
            </div>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-clay)] text-[var(--text-muted)]">
                <th className="py-2.5 pr-3 font-semibold">Tool</th>
                <th className="py-2.5 pr-3 font-semibold">Scope</th>
                <th className="py-2.5 pr-3 font-semibold">Arguments</th>
                <th className="py-2.5 font-semibold">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-clay)]">
              {MCP_TOOL_DEFINITIONS.map((tool) => (
                <tr key={tool.name} className="align-top">
                  <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--text-primary)] whitespace-nowrap">
                    {tool.name}
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    <span
                      className={`${scopeChipClass(tool.scope)} px-2 py-0.5 font-mono text-[10px] font-semibold`}
                    >
                      {tool.scope}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                    {tool.paramsSummary}
                  </td>
                  <td className="py-2.5 text-[var(--text-secondary)]">
                    {tool.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Safety notes */}
      <section className="clay-card space-y-4 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="clay-chip-peach inline-flex h-10 w-10 shrink-0 items-center justify-center">
            <ShieldCheck size={20} weight="duotone" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight">
              Safety &amp; controls
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Human-in-the-loop safeguards remain active for every agent call.
            </p>
          </div>
        </div>

        <ul className="grid gap-3 sm:grid-cols-3 text-xs text-[var(--text-secondary)]">
          <li className="clay-card-soft space-y-1 p-4">
            <p className="font-semibold text-[var(--text-primary)]">
              Ask mode by default
            </p>
            <p className="leading-relaxed">
              In Ask mode, <code className="font-mono">send_email</code> queues
              a pending request instead of sending. Only you can approve or
              reject in Settings.
            </p>
          </li>
          <li className="clay-card-soft space-y-1 p-4">
            <p className="font-semibold text-[var(--text-primary)]">
              Daily cap &amp; fact-check
            </p>
            <p className="leading-relaxed">
              Every send enforces your daily Asia/Kolkata cap, do-not-contact
              rules, required idempotency key, and sentence-level fact-check.
            </p>
          </li>
          <li className="clay-card-soft space-y-1 p-4">
            <p className="font-semibold text-[var(--text-primary)]">
              Revoke or rotate anytime
            </p>
            <p className="leading-relaxed">
              Tokens are hashed with SHA-256, capped at 10 active per account,
              rate-limited at 60 calls/min, and revocable in one click.
            </p>
          </li>
        </ul>

        <footer className="flex flex-col items-center justify-between gap-3 border-t border-[var(--border-clay)] pt-4 sm:flex-row">
          <p className="text-xs text-[var(--text-muted)]">
            Approving pending sends and changing agent mode are available only
            in the Overlap web app.
          </p>
          <LegalLinks />
        </footer>
      </section>
    </div>
  );
}
