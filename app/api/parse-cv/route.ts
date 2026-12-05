import { extractText } from "unpdf";
import { extractFromText } from "@/lib/extract";

const MAX_PDF_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_TEXT_CHARS = 200_000;
const ALLOWED_PDF_MIMES = new Set([
  "application/pdf",
  "application/x-pdf",
  "",
]);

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

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return Response.json(
        { error: "Invalid multipart form data." },
        { status: 400 }
      );
    }

    const fileEntry = formData.get("file");
    const textEntry = formData.get("text");

    if (fileEntry instanceof File && fileEntry.size > 0) {
      const fileName = fileEntry.name.toLowerCase();
      if (!fileName.endsWith(".pdf")) {
        return Response.json(
          { error: "Only .pdf files are supported." },
          { status: 400 }
        );
      }

      if (!ALLOWED_PDF_MIMES.has(fileEntry.type.toLowerCase())) {
        return Response.json(
          {
            error: `Unsupported file type "${fileEntry.type}". Please upload a PDF file.`,
          },
          { status: 415 }
        );
      }

      if (fileEntry.size > MAX_PDF_BYTES) {
        return Response.json(
          { error: "PDF file must be 4 MB or smaller." },
          { status: 413 }
        );
      }

      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      if (!hasPdfSignature(bytes)) {
        return Response.json(
          { error: "File does not appear to be a valid PDF document." },
          { status: 400 }
        );
      }

      try {
        const result = await extractText(bytes, { mergePages: true });
        const extractedText = result.text.slice(0, MAX_TEXT_CHARS).trim();

        if (!extractedText) {
          return Response.json(
            {
              error:
                "No selectable text was found in that PDF. Try pasting your CV text instead.",
            },
            { status: 422 }
          );
        }

        const facts = extractFromText(extractedText);
        return Response.json({ text: extractedText, facts });
      } catch {
        return Response.json(
          {
            error:
              "Could not read text from this PDF. Try pasting your CV text instead.",
          },
          { status: 422 }
        );
      }
    }

    if (fileEntry instanceof File && fileEntry.size === 0 && !textEntry) {
      return Response.json(
        { error: "Uploaded PDF file is empty." },
        { status: 400 }
      );
    }

    if (typeof textEntry === "string" && textEntry.trim()) {
      const text = textEntry.slice(0, MAX_TEXT_CHARS).trim();
      const facts = extractFromText(text);
      return Response.json({ text, facts });
    }

    return Response.json(
      { error: "Upload a PDF file or paste CV text." },
      { status: 400 }
    );
  }

  if (contentType.includes("application/json")) {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const rawText =
      typeof body === "object" &&
      body !== null &&
      "text" in body &&
      typeof (body as { text: unknown }).text === "string"
        ? (body as { text: string }).text
        : "";

    const text = rawText.slice(0, MAX_TEXT_CHARS).trim();
    if (!text) {
      return Response.json(
        { error: "Provide non-empty CV text." },
        { status: 400 }
      );
    }

    const facts = extractFromText(text);
    return Response.json({ text, facts });
  }

  return Response.json(
    { error: "Send multipart/form-data or application/json." },
    { status: 415 }
  );
}
