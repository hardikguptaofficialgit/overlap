import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { diffWords } from "@/lib/draft/diff";
import { factCheckDraft } from "@/lib/draft/factcheck";
import { generateDraftWithOptionalLlm } from "@/lib/draft/llm";
import { draftRegenerateRateLimiter } from "@/lib/rate-limit";
import { getStore } from "@/lib/store";
import type { Draft } from "@/lib/types";
import { draftGenerateSchema, routeIdSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const limit = await draftRegenerateRateLimiter.check(user.id);
  if (!limit.allowed) {
    return apiError(
      429,
      "RATE_LIMITED",
      `Too many regenerate requests. Try again in ${limit.retryAfterSeconds}s.`,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  const aiRateLimited = await checkAiRateLimit(
    user.id,
    "AI draft generation requests"
  );
  if (aiRateLimited) return aiRateLimited;

  const { id } = await params;
  const validId = routeIdSchema.safeParse(id);
  if (!validId.success) {
    return apiError(400, "INVALID_ID", "Invalid draft id.");
  }

  let rawBody: unknown = {};
  const contentLength = request.headers.get("content-length");
  if (contentLength !== "0") {
    try {
      const text = await request.text();
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return apiError(400, "INVALID_JSON", "Invalid JSON body.");
    }
  }

  const parsed = draftGenerateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid generation options."
    );
  }

  const store = getStore();
  const existing = await store.getDraft(user.id, validId.data);
  if (!existing) {
    return apiError(404, "NOT_FOUND", "Draft not found.");
  }

  const [personRecord, profile, allFacts] = await Promise.all([
    store.getPerson(existing.personId),
    store.getProfile(user.id),
    store.listFacts(user.id),
  ]);

  if (!personRecord) {
    return apiError(404, "NOT_FOUND", "Founder not found.");
  }

  const tone = parsed.data.tone;
  const seed =
    parsed.data.seed !== undefined
      ? parsed.data.seed
      : existing.tone === tone && existing.generatedBody
        ? (existing.seed ?? 0) + 1
        : 0;

  const generated = await generateDraftWithOptionalLlm({
    profile,
    sessionUserName: user.name,
    facts: allFacts,
    person: personRecord.person,
    company: personRecord.company,
    tone,
    seed,
  });

  const factCheck = factCheckDraft({
    body: generated.body,
    allowedFacts: generated.allowedFacts,
    generatedSentences: generated.sentences,
  });

  const diff = diffWords(generated.body, generated.body);

  let savedDraft: Draft = existing;
  if (parsed.data.save) {
    savedDraft = {
      ...existing,
      subject: generated.subject,
      body: generated.body,
      tone,
      engine: generated.engine,
      seed,
      generatedSubject: generated.subject,
      generatedBody: generated.body,
      generatedSentences: generated.sentences,
      updatedAt: new Date().toISOString(),
    };
    await store.saveDraft(user.id, savedDraft);
  }

  return Response.json({
    draft: savedDraft,
    subject: generated.subject,
    body: generated.body,
    tone,
    seed,
    engine: generated.engine,
    llmFallback: generated.llmFallback,
    sentences: generated.sentences,
    factCheck,
    diff,
    allowedFacts: generated.allowedFacts,
  });
}
