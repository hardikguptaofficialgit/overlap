import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getRequestOrigin } from "@/lib/integrations/google";
import { getStore, type OverlapStore } from "@/lib/store";
import type { ApiToken } from "@/lib/types";
import { evaluateMcpCors, withMcpCorsHeaders } from "./cors";
import { authenticateMcpBearerToken } from "./tokens";
import {
  MCP_TOOL_DEFINITIONS,
  mcpErr,
  type McpToolExecutionContext,
  runMcpToolCall,
} from "./tools";

export const MAX_MCP_BODY_BYTES = 1024 * 1024; // 1 MB

export function formatSdkToolError(errorMessage: string) {
  const strippedSdk = errorMessage.replace(/^MCP error -?\d+:\s*/i, "").trim();

  const notFoundMatch = strippedSdk.match(/^Tool (.+?) not found$/i);
  if (notFoundMatch?.[1]) {
    return mcpErr("UNKNOWN_TOOL", `Unknown tool: ${notFoundMatch[1]}`);
  }

  const disabledMatch = strippedSdk.match(/^Tool (.+?) disabled$/i);
  if (disabledMatch?.[1]) {
    return mcpErr("UNKNOWN_TOOL", `Unknown tool: ${disabledMatch[1]}`);
  }

  const cleanValidation = strippedSdk
    .replace(/^Input validation error:\s*/i, "")
    .replace(/^Invalid arguments for tool [^:]+:\s*/i, "")
    .trim();

  return mcpErr(
    "VALIDATION_ERROR",
    cleanValidation || "Invalid tool arguments."
  );
}

export function createOverlapMcpServer(ctx: McpToolExecutionContext): McpServer {
  const server = new McpServer({
    name: "overlap",
    version: "1.0.0",
  });

  // Override SDK fallback error builder so Zod input errors & unknown-tool errors
  // return clean { code, message } JSON + structuredContent without SDK prefixes or stack traces.
  (
    server as unknown as {
      createToolError: (errorMessage: string) => {
        isError: true;
        content: Array<{ type: "text"; text: string }>;
        structuredContent: Record<string, unknown>;
      };
    }
  ).createToolError = (errorMessage: string) => formatSdkToolError(errorMessage);

  for (const def of MCP_TOOL_DEFINITIONS) {
    server.registerTool(
      def.name,
      {
        description: def.description,
        inputSchema: def.inputSchema,
      },
      async (args, extra) =>
        runMcpToolCall(def, args as Record<string, unknown>, {
          ...ctx,
          signal: extra.signal,
        })
    );
  }

  return server;
}

function jsonRpcErrorResponse(
  status: number,
  code: number,
  message: string,
  headers?: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code, message },
      id: null,
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        ...(headers ?? {}),
      },
    }
  );
}

function prepareTransportRequest(request: Request): {
  transportRequest: Request;
  enableJsonResponse: boolean;
  rejectNotAcceptable: boolean;
} {
  if (request.method !== "POST") {
    return {
      transportRequest: request,
      enableJsonResponse: false,
      rejectNotAcceptable: false,
    };
  }

  const accept = request.headers.get("accept")?.toLowerCase() ?? "";
  const wantsJson = accept.includes("application/json");
  const wantsSse = accept.includes("text/event-stream");
  const wantsAny = accept === "" || accept.includes("*/*");

  // Reject explicit unsupported Accept types like text/plain
  if (!wantsJson && !wantsSse && !wantsAny) {
    return {
      transportRequest: request,
      enableJsonResponse: false,
      rejectNotAcceptable: true,
    };
  }

  const enableJsonResponse = (wantsJson && !wantsSse) || (!wantsSse && wantsAny);

  // SDK WebStandardStreamableHTTPServerTransport requires both media types in Accept
  if (wantsJson && wantsSse) {
    return {
      transportRequest: request,
      enableJsonResponse,
      rejectNotAcceptable: false,
    };
  }

  const headers = new Headers(request.headers);
  headers.set("accept", "application/json, text/event-stream");
  const transportRequest = new Request(request.url, {
    method: request.method,
    headers,
    body: request.body,
    // @ts-expect-error duplex is required by Node fetch Request when forwarding a body stream
    duplex: "half",
  });

  return {
    transportRequest,
    enableJsonResponse,
    rejectNotAcceptable: false,
  };
}

export interface HandleMcpHttpOptions {
  store?: OverlapStore;
  fetchFn?: typeof fetch;
  dailyCap?: number;
}

/**
 * Handles POST / GET / DELETE / OPTIONS for /api/mcp in stateless mode.
 */
export async function handleMcpHttpRequest(
  request: Request,
  options: HandleMcpHttpOptions = {}
): Promise<Response> {
  const cors = evaluateMcpCors(request);
  if (!cors.allowed) {
    return jsonRpcErrorResponse(403, -32000, "Origin not allowed.");
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: cors.headers,
    });
  }

  const store = options.store ?? getStore();
  const authResult = await authenticateMcpBearerToken(
    request.headers.get("authorization"),
    store
  );
  if (!authResult.ok) {
    console.warn("[mcp] auth rejected:", authResult.reason);
    const wwwAuthenticate =
      authResult.reason === "mcp_auth_missing"
        ? 'Bearer realm="overlap"'
        : 'Bearer realm="overlap", error="invalid_token"';
    return withMcpCorsHeaders(
      jsonRpcErrorResponse(401, -32001, "Authentication required.", {
        "WWW-Authenticate": wwwAuthenticate,
      }),
      cors.headers
    );
  }

  if (request.method !== "POST") {
    const message =
      request.method === "GET"
        ? "Method Not Allowed: Stateless MCP server does not offer a GET SSE stream."
        : request.method === "DELETE"
          ? "Method Not Allowed: Stateless MCP server has no session to terminate."
          : "Method Not Allowed.";
    return withMcpCorsHeaders(
      jsonRpcErrorResponse(405, -32000, message, {
        Allow: "POST, OPTIONS",
      }),
      cors.headers
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_MCP_BODY_BYTES) {
    return withMcpCorsHeaders(
      jsonRpcErrorResponse(
        413,
        -32000,
        `Payload Too Large: Request body must not exceed ${MAX_MCP_BODY_BYTES} bytes.`
      ),
      cors.headers
    );
  }

  const { transportRequest, enableJsonResponse, rejectNotAcceptable } =
    prepareTransportRequest(request);
  if (rejectNotAcceptable) {
    return withMcpCorsHeaders(
      jsonRpcErrorResponse(
        406,
        -32000,
        "Not Acceptable: Client must accept application/json or text/event-stream."
      ),
      cors.headers
    );
  }

  const origin = getRequestOrigin(request);
  const server = createOverlapMcpServer({
    userId: authResult.userId,
    token: authResult.token as ApiToken,
    origin,
    store,
    fetchFn: options.fetchFn,
    dailyCap: options.dailyCap,
  });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse,
    keepAliveMs: 0,
    maxRequestBodySize: MAX_MCP_BODY_BYTES,
  });

  await server.connect(transport);
  const response = await transport.handleRequest(transportRequest);
  return withMcpCorsHeaders(response, cors.headers);
}
