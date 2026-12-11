import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  addSnippetToList,
  deleteSnippetFromList,
  snippetCreateSchema,
  snippetDeleteSchema,
  snippetPatchSchema,
  updateSnippetInList,
} from "@/lib/snippets";
import { getUserSnippets, saveUserSnippets } from "@/lib/snippets-store";
import { getStore } from "@/lib/store";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const snippets = await getUserSnippets(user.id, getStore());
  return Response.json({ snippets });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = snippetCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid snippet payload."
    );
  }

  const store = getStore();
  const existing = await getUserSnippets(user.id, store);
  const result = addSnippetToList(existing, parsed.data);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message);
  }

  const saved = await saveUserSnippets(user.id, result.snippets, store);
  return Response.json(
    { snippet: result.snippet, snippets: saved },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = snippetPatchSchema.safeParse(rawBody);
  if (!parsed.success || !parsed.data.id) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      !parsed.success
        ? (parsed.error.issues[0]?.message ?? "Invalid snippet update.")
        : "Snippet id is required."
    );
  }

  const store = getStore();
  const existing = await getUserSnippets(user.id, store);
  const result = updateSnippetInList(existing, parsed.data.id, {
    label: parsed.data.label,
    text: parsed.data.text,
  });
  if (!result.ok) {
    return apiError(result.status, result.code, result.message);
  }

  const saved = await saveUserSnippets(user.id, result.snippets, store);
  return Response.json({ snippet: result.snippet, snippets: saved });
}

export async function DELETE(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const url = new URL(request.url);
  let rawId: unknown = url.searchParams.get("id");
  if (!rawId) {
    try {
      const text = await request.text();
      if (text.trim()) {
        const parsedJson = JSON.parse(text) as { id?: unknown };
        rawId = parsedJson.id;
      }
    } catch {
      return apiError(400, "INVALID_JSON", "Invalid JSON body.");
    }
  }

  const parsed = snippetDeleteSchema.safeParse({ id: rawId });
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Snippet id is required."
    );
  }

  const store = getStore();
  const existing = await getUserSnippets(user.id, store);
  const result = deleteSnippetFromList(existing, parsed.data.id);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message);
  }

  const saved = await saveUserSnippets(user.id, result.snippets, store);
  return Response.json({
    deleted: true,
    id: parsed.data.id,
    snippets: saved,
  });
}
