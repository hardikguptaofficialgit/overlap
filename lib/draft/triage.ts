export type TriageAction =
  | { type: "next" }
  | { type: "prev" }
  | { type: "edit" }
  | { type: "send" }
  | { type: "copy" }
  | { type: "close_dialog" };

export interface TriageKeyTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

/**
 * Returns true when keyboard focus is inside a text entry control or editable
 * element so triage hotkeys never hijack typing.
 */
export function isTypingInputTarget(
  target: TriageKeyTargetLike | null | undefined
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName?.toUpperCase() ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (typeof target.closest === "function") {
    return Boolean(target.closest("[contenteditable='true']"));
  }
  return false;
}

/**
 * Pure keyboard shortcut resolver for the draft triage view.
 * J next, K prev, E open editor, S send (with confirm), C copy.
 */
export function resolveTriageKeyAction(input: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  isTyping?: boolean;
  dialogOpen?: boolean;
}): TriageAction | null {
  if (input.dialogOpen) {
    return input.key === "Escape" ? { type: "close_dialog" } : null;
  }
  if (input.isTyping) return null;
  if (input.metaKey || input.ctrlKey || input.altKey) return null;

  const lower = input.key.toLowerCase();
  switch (lower) {
    case "j":
      return { type: "next" };
    case "k":
      return { type: "prev" };
    case "e":
      return { type: "edit" };
    case "s":
      return { type: "send" };
    case "c":
      return { type: "copy" };
    default:
      return null;
  }
}

/** Parses and deduplicates `?ids=a,b,c` query values preserving order. */
export function parseTriageIds(
  raw: string | string[] | undefined,
  isValidId: (id: string) => boolean,
  maxItems = 25
): string[] {
  const joined = Array.isArray(raw) ? raw.join(",") : (raw ?? "");
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of joined.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed) || !isValidId(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= maxItems) break;
  }

  return result;
}
