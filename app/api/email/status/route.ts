import { requireApiUser } from "@/lib/auth/session";
import { fromAddress, isResendConfigured } from "@/lib/email/send-test";

export async function GET() {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  return Response.json({
    configured: isResendConfigured(),
    from: fromAddress(),
  });
}
