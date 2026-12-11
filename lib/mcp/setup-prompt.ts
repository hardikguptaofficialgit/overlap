export const DEFAULT_MCP_ORIGIN = "https://overlap-proofr.vercel.app";
export const MCP_TOKEN_PLACEHOLDER = "YOUR_OVERLAP_TOKEN";

export interface BuildSetupPromptInput {
  origin: string;
  token?: string | null;
}

function normalizeOrigin(origin: string | undefined): string {
  const trimmed = origin?.trim().replace(/\/+$/, "");
  return trimmed ? trimmed : DEFAULT_MCP_ORIGIN;
}

function normalizeToken(token: string | null | undefined): string {
  const trimmed = token?.trim();
  return trimmed ? trimmed : MCP_TOKEN_PLACEHOLDER;
}

/**
 * Builds a copy-ready agent setup prompt for connecting an MCP client to Overlap.
 * Pure helper: never logs or persists tokens.
 */
export function buildSetupPrompt({
  origin,
  token,
}: BuildSetupPromptInput): string {
  const resolvedOrigin = normalizeOrigin(origin);
  const resolvedToken = normalizeToken(token);
  const mcpUrl = `${resolvedOrigin}/api/mcp`;
  const settingsUrl = `${resolvedOrigin}/settings`;

  return [
    "Set up the Overlap MCP server in this client, verify the connection, and follow the Overlap outreach workflows below.",
    "",
    "1. Add the Overlap MCP server",
    "- Transport: Streamable HTTP",
    `- URL: ${mcpUrl}`,
    `- Header: Authorization: Bearer ${resolvedToken}`,
    ...(resolvedToken === MCP_TOKEN_PLACEHOLDER
      ? [
          `- Note: replace ${MCP_TOKEN_PLACEHOLDER} with your Overlap API token from ${settingsUrl}.`,
        ]
      : []),
    "",
    "Client config hints (pick the one for this client):",
    `- Cursor: add an HTTP server named "overlap" in .cursor/mcp.json with url "${mcpUrl}" and headers.Authorization "Bearer ${resolvedToken}".`,
    `- Claude: run \`claude mcp add --transport http overlap ${mcpUrl} --header "Authorization: Bearer ${resolvedToken}"\` (or in claude_desktop_config.json use npx -y mcp-remote "${mcpUrl}" --header "Authorization: Bearer ${resolvedToken}").`,
    `- ChatGPT: add a Developer Mode MCP connector pointing to ${mcpUrl} (include the Bearer header if your connector settings support custom headers).`,
    `- Codex: in ~/.codex/config.toml add [mcp_servers.overlap] with url = "${mcpUrl}" and bearer_token_env_var = "OVERLAP_MCP_TOKEN" (export OVERLAP_MCP_TOKEN="${resolvedToken}").`,
    `- Antigravity: run \`agy mcp add --header "Authorization: Bearer ${resolvedToken}" overlap ${mcpUrl}\` (or in mcp_config.json set serverUrl "${mcpUrl}" and headers.Authorization "Bearer ${resolvedToken}").`,
    "",
    "2. Test the connection and report pass/fail",
    "- Run MCP initialize.",
    "- Run tools/list and confirm Overlap tools are available.",
    "- Call `list_matches` with limit 3.",
    "- Report PASS or FAIL for each of those three checks, and stop with a clear fix step if any check fails.",
    "",
    "3. Key Overlap workflows (use only Overlap MCP tools)",
    "- Find matches: inspect or refine profile context with `get_profile` and `update_profile_facts`. Search ranked founders using `list_matches` (supports stage, city, domain, hiring, limit, cursor), then inspect details via `get_founder`, `get_company`, `why_this_founder`, and `find_email`.",
    "- Grounded drafts (no invented facts): create and refine drafts with `create_draft`, `get_draft`, `list_drafts`, `update_draft`, `rewrite_sentence`, and `suggest_subjects`. Never invent credentials, metrics, or shared history. Always run `fact_check_draft` before any send.",
    "- What needs action today: check `get_board`, `list_tasks`, `list_pending_sends`, and `get_send_status` to review open follow-ups, queued approvals, and remaining daily send quota. Manage follow-up tasks with `create_task`, `complete_task`, `add_task_to_calendar`, and `list_calendar_events`.",
    "- Day 3/7 follow-ups: generate grounded Day-3 or Day-7 follow-ups with `write_follow_up` (pass draftId and day 3 or 7).",
    "- Replies and suggested answers: pull Gmail replies with `sync_replies`, draft a grounded response with `suggest_reply` (pass draftId and replyText), and update board state with `move_card`.",
    "",
    "4. Approval mode and safety rules",
    `- Ask-first by default: check \`get_send_status\` before calling \`send_email\`. Never auto-send unless I turned agent mode to "auto" in ${settingsUrl}.`,
    "- In \"ask\" mode, `send_email` (requires draftId, to, and a unique idempotencyKey) queues an approval request in Settings instead of sending directly.",
    "- Always respect my daily send cap and do-not-contact list (`list_do_not_contact`, `add_do_not_contact`, `remove_do_not_contact`).",
  ].join("\n");
}
