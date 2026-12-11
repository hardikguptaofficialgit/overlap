import { getRequestOrigin } from "@/lib/integrations/google";

const MCP_ALLOWED_METHODS = "GET, POST, DELETE, OPTIONS";
const MCP_ALLOWED_HEADERS =
  "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID";
const MCP_EXPOSE_HEADERS = "Mcp-Session-Id";

function normalizeOrigin(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function parseAllowedMcpOrigins(
  rawEnv = process.env.MCP_ALLOWED_ORIGINS
): Set<string> {
  const allowed = new Set<string>();
  if (rawEnv) {
    for (const part of rawEnv.split(",")) {
      const normalized = normalizeOrigin(part);
      if (normalized) {
        allowed.add(normalized);
      }
    }
  }
  for (const envUrl of [process.env.AUTH_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    const normalized = normalizeOrigin(envUrl);
    if (normalized) {
      allowed.add(normalized);
    }
  }
  return allowed;
}

export type McpCorsEvaluation =
  | {
      allowed: true;
      origin: string | null;
      headers: Record<string, string>;
    }
  | {
      allowed: false;
      origin: string;
    };

/**
 * Evaluates Origin header for DNS rebinding protection & CORS on /api/mcp.
 * - Missing Origin header (CLI / server-to-server) is allowed.
 * - Present Origin header must match app origin or MCP_ALLOWED_ORIGINS; otherwise 403.
 */
export function evaluateMcpCors(
  request: Request,
  rawAllowedEnv = process.env.MCP_ALLOWED_ORIGINS
): McpCorsEvaluation {
  const rawOrigin = request.headers.get("origin");
  if (rawOrigin === null) {
    return {
      allowed: true,
      origin: null,
      headers: {
        Vary: "Origin",
      },
    };
  }

  const normalizedOrigin = normalizeOrigin(rawOrigin);
  if (!normalizedOrigin) {
    return { allowed: false, origin: rawOrigin };
  }

  const allowed = parseAllowedMcpOrigins(rawAllowedEnv);
  const requestOrigin = normalizeOrigin(getRequestOrigin(request));
  if (requestOrigin) {
    allowed.add(requestOrigin);
  }
  const urlOrigin = normalizeOrigin(request.url);
  if (urlOrigin) {
    allowed.add(urlOrigin);
  }

  if (!allowed.has(normalizedOrigin)) {
    return { allowed: false, origin: rawOrigin };
  }

  return {
    allowed: true,
    origin: normalizedOrigin,
    headers: {
      "Access-Control-Allow-Origin": normalizedOrigin,
      "Access-Control-Allow-Methods": MCP_ALLOWED_METHODS,
      "Access-Control-Allow-Headers": MCP_ALLOWED_HEADERS,
      "Access-Control-Expose-Headers": MCP_EXPOSE_HEADERS,
      Vary: "Origin",
    },
  };
}

export function withMcpCorsHeaders(
  response: Response,
  corsHeaders: Record<string, string>
): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
