import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import {
  deleteSnippetFromList,
  snippetPatchSchema,
  updateSnippetInList,
} from "@/lib/snippets";
import { getUserSnippets, saveUserSnippets } from "@/lib/snippets-store";
import { getStore } from "@/lib/store";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Invalid JSON body.");
  }

  const parsed = snippetPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid snippet update."
    );
  }

  const store = getStore();
  const existing = await getUserSnippets(user.id, store);
  const result = updateSnippetInList(existing, id, {
    label: parsed.data.label,
    text: parsed.data.text,
  });
  if (!result.ok) {
    return apiError(result.status, result.code, result.message);
  }

  const saved = await saveUserSnippets(user.id, result.snippets, store);
  return Response.json({ snippet: result.snippet, snippets: saved });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  const store = getStore();
  const existing = await getUserSnippets(user.id, store);
  const result = deleteSnippetFromList(existing, id);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message);
  }

  const saved = await saveUserSnippets(user.id, result.snippets, store);
  return Response.json({
    deleted: true,
    id,
    snippets: saved,
  });
}
