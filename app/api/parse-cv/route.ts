import { extractText } from "unpdf";
import { extractCvWithAi } from "@/lib/ai/extract-cv";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { aiCallsRateLimiter, parseCvRateLimiter } from "@/lib/rate-limit";
import {
  ALLOWED_PDF_MIMES,
  MAX_CV_TEXT_CHARS,
  MAX_PDF_BYTES,
  parseCvJsonSchema,
  parseCvMultipartMetaSchema,
} from "@/lib/validation";

function hasPdfSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

async function extractCvResponse(
  userId: string,
  text: string,
  signal?: AbortSignal
): Promise<Response> {
  const aiLimit = await aiCallsRateLimiter.check(userId);
  if (!aiLimit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many AI extraction requests. Try again in ${aiLimit.retryAfterSeconds}s.`,
      { "Retry-After": String(aiLimit.retryAfterSeconds) }
    );
  }

  const extracted = await extractCvWithAi(text, { signal });
  return Response.json({
    text,
    facts: extracted.facts,
    engine: extracted.engine,
    name: extracted.name,
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await parseCvRateLimiter.check(`${user.id}:parse-cv`);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      "Too many CV parse requests. Please wait a moment and try again.",
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return apiError(400, "INVALID_MULTIPART", "Invalid multipart form data.");
    }

    const fileEntry = formData.get("file");
    const textEntry = formData.get("text");

    if (fileEntry instanceof File && fileEntry.size > 0) {
      if (!ALLOWED_PDF_MIMES.has(fileEntry.type.toLowerCase())) {
        return apiError(
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          `Unsupported file type "${fileEntry.type}". Please upload a PDF file.`
        );
      }

      if (fileEntry.size > MAX_PDF_BYTES) {
        return apiError(
          413,
          "PAYLOAD_TOO_LARGE",
          "PDF file must be 4 MB or smaller."
        );
      }

      const meta = parseCvMultipartMetaSchema.safeParse({
        name: fileEntry.name,
        type: fileEntry.type,
        size: fileEntry.size,
      });
      if (!meta.success) {
        return apiError(
          400,
          "VALIDATION_ERROR",
          meta.error.issues[0]?.message ?? "Invalid PDF metadata."
        );
      }

      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      if (!hasPdfSignature(bytes)) {
        return apiError(
          400,
          "INVALID_PDF",
          "File does not appear to be a valid PDF document."
        );
      }

      try {
        const result = await extractText(bytes, { mergePages: true });
        const extractedText = result.text.slice(0, MAX_CV_TEXT_CHARS).trim();

        if (!extractedText) {
          return apiError(
            422,
            "EMPTY_PDF_TEXT",
            "No selectable text was found in that PDF. Try pasting your CV text instead."
          );
        }

        return extractCvResponse(user.id, extractedText, request.signal);
      } catch {
        return apiError(
          422,
          "PDF_PARSE_FAILED",
          "Could not read text from this PDF. Try pasting your CV text instead."
        );
      }
    }

    if (fileEntry instanceof File && fileEntry.size === 0 && !textEntry) {
      return apiError(400, "EMPTY_FILE", "Uploaded PDF file is empty.");
    }

    if (typeof textEntry === "string" && textEntry.trim()) {
      const parsedText = parseCvJsonSchema.safeParse({ text: textEntry });
      if (!parsedText.success) {
        return apiError(
          400,
          "VALIDATION_ERROR",
          parsedText.error.issues[0]?.message ?? "Provide non-empty CV text."
        );
      }
      return extractCvResponse(user.id, parsedText.data.text, request.signal);
    }

    return apiError(
      400,
      "MISSING_INPUT",
      "Upload a PDF file or paste CV text."
    );
  }

  if (contentType.includes("application/json")) {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(400, "INVALID_JSON", "Invalid JSON body.");
    }

    const parsed = parseCvJsonSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Provide non-empty CV text."
      );
    }

    return extractCvResponse(user.id, parsed.data.text, request.signal);
  }

  return apiError(
    415,
    "UNSUPPORTED_MEDIA_TYPE",
    "Send multipart/form-data or application/json."
  );
}
