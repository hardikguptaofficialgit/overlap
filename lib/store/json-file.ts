import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/** Writes JSON atomically via a temporary sibling file and rename. */
export async function atomicWriteJson(
  filePath: string,
  data: unknown
): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tmpPath, filePath);
}

/** Reads and parses a JSON file, returning fallback when the file does not exist. */
export async function readJsonOrDefault<T>(
  filePath: string,
  fallback: T
): Promise<T> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return fallback;
    }
    throw error;
  }
}

/** Validates and encodes a path segment to prevent directory traversal. */
export function safePathSegment(value: string, label = "identifier"): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") {
    throw new Error(`Invalid ${label}.`);
  }
  if (trimmed.includes("/") || trimmed.includes("\\") || trimmed.includes("\0")) {
    throw new Error(`Invalid ${label}.`);
  }
  const encoded = encodeURIComponent(trimmed);
  if (!encoded || encoded === "." || encoded === "..") {
    throw new Error(`Invalid ${label}.`);
  }
  return encoded;
}
