import {
  createPixelGifResponse,
  recordOpenForToken,
} from "@/lib/email/open-pixel";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    await recordOpenForToken({
      token,
      userAgent: request.headers.get("user-agent"),
    });
  } catch {
    // Open tracking never errors; always return the 43-byte GIF.
  }

  return createPixelGifResponse();
}
