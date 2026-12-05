export type DiffSegmentType = "equal" | "added" | "removed";

export interface DiffSegment {
  type: DiffSegmentType;
  text: string;
}

export interface WordDiffResult {
  segments: DiffSegment[];
  hasChanges: boolean;
  addedWords: number;
  removedWords: number;
}

/** Tokenizes text into alternating word/punctuation tokens and whitespace runs. */
function tokenizePreservingSpace(text: string): string[] {
  if (!text) return [];
  return text.match(/\S+|\s+/g) ?? [];
}

function isWhitespaceToken(token: string): boolean {
  return /^\s+$/.test(token);
}

function pushMerged(
  segments: DiffSegment[],
  type: DiffSegmentType,
  text: string
) {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last && last.type === type) {
    last.text += text;
  } else {
    segments.push({ type, text });
  }
}

/**
 * Computes a deterministic word-level diff between original and edited text
 * using common prefix/suffix trimming and an LCS dynamic programming table.
 */
export function diffWords(original: string, edited: string): WordDiffResult {
  if (original === edited) {
    return {
      segments: original ? [{ type: "equal", text: original }] : [],
      hasChanges: false,
      addedWords: 0,
      removedWords: 0,
    };
  }

  const a = tokenizePreservingSpace(original);
  const b = tokenizePreservingSpace(edited);

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }

  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  const m = midA.length;
  const n = midB.length;

  // Guard against extreme token matrices by falling back cleanly when huge.
  const segments: DiffSegment[] = [];
  if (start > 0) {
    pushMerged(segments, "equal", a.slice(0, start).join(""));
  }

  let addedWords = 0;
  let removedWords = 0;

  if (m * n > 250_000) {
    const removedText = midA.join("");
    const addedText = midB.join("");
    if (removedText) {
      pushMerged(segments, "removed", removedText);
      removedWords += midA.filter((t) => !isWhitespaceToken(t)).length;
    }
    if (addedText) {
      pushMerged(segments, "added", addedText);
      addedWords += midB.filter((t) => !isWhitespaceToken(t)).length;
    }
  } else {
    // Classic LCS DP table on midA (length m) and midB (length n)
    const width = n + 1;
    const dp = new Uint32Array((m + 1) * width);

    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midA[i] === midB[j]) {
          dp[i * width + j] = dp[(i + 1) * width + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * width + j];
          const right = dp[i * width + (j + 1)];
          dp[i * width + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        pushMerged(segments, "equal", midA[i]!);
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        const tok = midA[i]!;
        pushMerged(segments, "removed", tok);
        if (!isWhitespaceToken(tok)) removedWords += 1;
        i += 1;
      } else {
        const tok = midB[j]!;
        pushMerged(segments, "added", tok);
        if (!isWhitespaceToken(tok)) addedWords += 1;
        j += 1;
      }
    }

    while (i < m) {
      const tok = midA[i]!;
      pushMerged(segments, "removed", tok);
      if (!isWhitespaceToken(tok)) removedWords += 1;
      i += 1;
    }

    while (j < n) {
      const tok = midB[j]!;
      pushMerged(segments, "added", tok);
      if (!isWhitespaceToken(tok)) addedWords += 1;
      j += 1;
    }
  }

  if (endA < a.length) {
    pushMerged(segments, "equal", a.slice(endA).join(""));
  }

  return {
    segments,
    hasChanges: addedWords > 0 || removedWords > 0 || original !== edited,
    addedWords,
    removedWords,
  };
}
