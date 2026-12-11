import { z } from "zod";
import type { Snippet } from "@/lib/types";

export const MAX_SNIPPETS = 20;
export const SNIPPET_LABEL_MAX = 40;
export const SNIPPET_TEXT_MAX = 500;

export const snippetIdSchema = z
  .string()
  .trim()
  .min(1, "Snippet id is required.")
  .max(120, "Invalid snippet id.");

export const snippetLabelSchema = z
  .string()
  .trim()
  .min(1, "Snippet label is required.")
  .max(
    SNIPPET_LABEL_MAX,
    `Snippet label must be ${SNIPPET_LABEL_MAX} characters or fewer.`
  );

export const snippetTextSchema = z
  .string()
  .trim()
  .min(1, "Snippet text is required.")
  .max(
    SNIPPET_TEXT_MAX,
    `Snippet text must be ${SNIPPET_TEXT_MAX} characters or fewer.`
  );

export const snippetCreateSchema = z.object({
  label: snippetLabelSchema,
  text: snippetTextSchema,
});

export const snippetPatchSchema = z
  .object({
    id: snippetIdSchema.optional(),
    label: snippetLabelSchema.optional(),
    text: snippetTextSchema.optional(),
  })
  .refine(
    (data) => data.label !== undefined || data.text !== undefined,
    { message: "Provide label or text to update." }
  );

export const snippetDeleteSchema = z.object({
  id: snippetIdSchema,
});

export type SnippetMutationResult =
  | { ok: true; snippets: Snippet[]; snippet: Snippet }
  | { ok: false; status: 400 | 404; code: string; message: string };

/** Pure helper: validates limit and appends a new snippet. */
export function addSnippetToList(
  existing: ReadonlyArray<Snippet>,
  input: { label: string; text: string },
  options?: { id?: string; nowIso?: string }
): SnippetMutationResult {
  const parsed = snippetCreateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Invalid snippet payload.",
    };
  }
  if (existing.length >= MAX_SNIPPETS) {
    return {
      ok: false,
      status: 400,
      code: "SNIPPET_LIMIT_REACHED",
      message: `You can save up to ${MAX_SNIPPETS} snippets.`,
    };
  }

  const snippet: Snippet = {
    id:
      options?.id ??
      (typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `snip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    label: parsed.data.label,
    text: parsed.data.text,
    updatedAt: options?.nowIso ?? new Date().toISOString(),
  };

  return {
    ok: true,
    snippet,
    snippets: [...existing, snippet],
  };
}

/** Pure helper: updates label/text of an existing snippet by id. */
export function updateSnippetInList(
  existing: ReadonlyArray<Snippet>,
  id: string,
  patch: { label?: string; text?: string },
  nowIso = new Date().toISOString()
): SnippetMutationResult {
  const idParsed = snippetIdSchema.safeParse(id);
  if (!idParsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: idParsed.error.issues[0]?.message ?? "Invalid snippet id.",
    };
  }

  const patchParsed = snippetPatchSchema.safeParse(patch);
  if (!patchParsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message:
        patchParsed.error.issues[0]?.message ?? "Invalid snippet update.",
    };
  }

  const index = existing.findIndex((item) => item.id === idParsed.data);
  if (index === -1) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "Snippet not found.",
    };
  }

  const current = existing[index]!;
  const updated: Snippet = {
    ...current,
    label: patchParsed.data.label ?? current.label,
    text: patchParsed.data.text ?? current.text,
    updatedAt: nowIso,
  };
  const next = existing.map((item, idx) => (idx === index ? updated : item));

  return {
    ok: true,
    snippet: updated,
    snippets: next,
  };
}

/** Pure helper: removes a snippet by id. */
export function deleteSnippetFromList(
  existing: ReadonlyArray<Snippet>,
  id: string
): SnippetMutationResult {
  const idParsed = snippetIdSchema.safeParse(id);
  if (!idParsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: idParsed.error.issues[0]?.message ?? "Invalid snippet id.",
    };
  }

  const target = existing.find((item) => item.id === idParsed.data);
  if (!target) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "Snippet not found.",
    };
  }

  return {
    ok: true,
    snippet: target,
    snippets: existing.filter((item) => item.id !== idParsed.data),
  };
}
