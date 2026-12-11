import { handleMcpHttpRequest } from "@/lib/mcp/server";

// Cache Components uses Node.js runtime by default; explicit `runtime` export is disallowed.
export const maxDuration = 60;

export async function POST(request: Request) {
  return handleMcpHttpRequest(request);
}

export async function GET(request: Request) {
  return handleMcpHttpRequest(request);
}

export async function DELETE(request: Request) {
  return handleMcpHttpRequest(request);
}

export async function OPTIONS(request: Request) {
  return handleMcpHttpRequest(request);
}
