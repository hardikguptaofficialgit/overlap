import { randomUUID } from "node:crypto";
import { type AiRateLimiterLike, checkAiRateLimit } from "@/lib/ai/rate-limit";
import { isRecipientBlockedByDnc } from "@/lib/email/dnc";
import { aiCallsRateLimiter } from "@/lib/rate-limit";
import type { OverlapStore, PersonWithCompany } from "@/lib/store";
import type {
  Company,
  DoNotContactEntry,
  Draft,
  DraftTone,
  Fact,
  Person,
  Profile,
} from "@/lib/types";
import { MAX_BATCH_DRAFTS } from "@/lib/validation";
import { generateDraftWithOptionalLlm } from "./llm";

export { MAX_BATCH_DRAFTS };

export interface BatchDraftItemResult {
  personId: string;
  draftId: string | null;
  error: string | null;
}

export type BatchDraftPlanItem =
  | { personId: string; action: "create"; record: PersonWithCompany }
  | { personId: string; action: "skip"; error: string };

function extractCompanyHostname(website: string | undefined): string | null {
  if (!website) return null;
  try {
    const withScheme = /^https?:\/\//i.test(website)
      ? website
      : `https://${website}`;
    const hostname = new URL(withScheme).hostname.toLowerCase();
    return hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

export function isPersonBlockedByDnc(
  person: Person,
  company: Company,
  dncEntries: ReadonlyArray<DoNotContactEntry>
): DoNotContactEntry | null {
  if (person.email) {
    const hit = isRecipientBlockedByDnc(person.email, dncEntries);
    if (hit) return hit;
  }
  const hostname = extractCompanyHostname(company.website);
  if (hostname) {
    return isRecipientBlockedByDnc(`check@${hostname}`, dncEntries);
  }
  return null;
}

/**
 * Pure planner for batch draft creation: skips missing founders, duplicates,
 * do-not-contact entries, and founders who already have a draft.
 */
export function planBatchDraftItems(input: {
  personIds: ReadonlyArray<string>;
  peopleById: ReadonlyMap<string, PersonWithCompany>;
  existingDrafts: ReadonlyArray<Draft>;
  dncEntries: ReadonlyArray<DoNotContactEntry>;
}): BatchDraftPlanItem[] {
  const existingPersonIds = new Set(input.existingDrafts.map((d) => d.personId));
  const seenInBatch = new Set<string>();
  const plan: BatchDraftPlanItem[] = [];

  for (const personId of input.personIds) {
    if (seenInBatch.has(personId)) {
      plan.push({
        personId,
        action: "skip",
        error: "Duplicate founder in batch.",
      });
      continue;
    }
    seenInBatch.add(personId);

    const record = input.peopleById.get(personId);
    if (!record) {
      plan.push({
        personId,
        action: "skip",
        error: "Founder not found.",
      });
      continue;
    }

    if (isPersonBlockedByDnc(record.person, record.company, input.dncEntries)) {
      plan.push({
        personId,
        action: "skip",
        error: "Blocked by do-not-contact list.",
      });
      continue;
    }

    if (existingPersonIds.has(personId)) {
      plan.push({
        personId,
        action: "skip",
        error: "Draft already exists for this founder.",
      });
      continue;
    }

    plan.push({
      personId,
      action: "create",
      record,
    });
  }

  return plan;
}

/**
 * Shared single-draft grounded generation builder used by POST /api/drafts
 * and POST /api/drafts/batch.
 */
export async function createGroundedDraftForPerson(input: {
  userId: string;
  sessionUserName?: string | null;
  person: Person;
  company: Company;
  profile: Profile | null;
  facts: Fact[];
  tone?: DraftTone;
  toEmail?: string | null;
  nowIso?: string;
  apiKey?: string | null;
  metaApiKey?: string | null;
  fetchFn?: typeof fetch;
}): Promise<Draft> {
  const tone =
    input.tone ?? input.profile?.preferences?.preferredTone ?? "short";
  const generated = await generateDraftWithOptionalLlm({
    profile: input.profile,
    sessionUserName: input.sessionUserName,
    facts: input.facts,
    person: input.person,
    company: input.company,
    tone,
    seed: 0,
    apiKey: input.apiKey,
    metaApiKey: input.metaApiKey,
    fetchFn: input.fetchFn,
  });

  const now = input.nowIso ?? new Date().toISOString();
  return {
    id: randomUUID(),
    userId: input.userId,
    personId: input.person.id,
    companyId: input.company.id,
    toEmail:
      input.toEmail !== undefined ? input.toEmail : (input.person.email ?? null),
    subject: generated.subject,
    body: generated.body,
    status: "draft",
    tone,
    engine: generated.engine,
    seed: 0,
    generatedSubject: generated.subject,
    generatedBody: generated.body,
    generatedSentences: generated.sentences,
    createdAt: now,
    updatedAt: now,
  };
}

export async function runBatchDraft(input: {
  userId: string;
  sessionUserName?: string | null;
  personIds: ReadonlyArray<string>;
  tone?: DraftTone;
  store: OverlapStore;
  rateLimiter?: AiRateLimiterLike;
  apiKey?: string | null;
  metaApiKey?: string | null;
  fetchFn?: typeof fetch;
}): Promise<
  | { rateLimitedResponse: Response; results?: never; draftIds?: never }
  | {
      rateLimitedResponse?: never;
      results: BatchDraftItemResult[];
      draftIds: string[];
    }
> {
  const { store, userId } = input;
  const [existingDrafts, dncEntries, people, profile, allFacts] =
    await Promise.all([
      store.listDrafts(userId),
      store.listDoNotContact(userId),
      store.listPeople(),
      store.getProfile(userId),
      store.listFacts(userId),
    ]);

  const peopleById = new Map(people.map((entry) => [entry.person.id, entry]));
  const plan = planBatchDraftItems({
    personIds: input.personIds,
    peopleById,
    existingDrafts,
    dncEntries,
  });

  const limiter = input.rateLimiter ?? aiCallsRateLimiter;
  const results: BatchDraftItemResult[] = [];
  const draftIds: string[] = [];
  let createdAny = false;
  let rateLimitExhaustedMessage: string | null = null;

  for (const item of plan) {
    if (item.action === "skip") {
      results.push({
        personId: item.personId,
        draftId: null,
        error: item.error,
      });
      continue;
    }

    if (rateLimitExhaustedMessage) {
      results.push({
        personId: item.personId,
        draftId: null,
        error: rateLimitExhaustedMessage,
      });
      continue;
    }

    const rateLimitRes = await checkAiRateLimit(
      userId,
      "AI draft generation requests",
      limiter
    );
    if (rateLimitRes) {
      if (!createdAny && results.every((r) => r.draftId === null)) {
        return { rateLimitedResponse: rateLimitRes };
      }
      rateLimitExhaustedMessage =
        "Too many AI draft generation requests. Try again shortly.";
      results.push({
        personId: item.personId,
        draftId: null,
        error: rateLimitExhaustedMessage,
      });
      continue;
    }

    const draft = await createGroundedDraftForPerson({
      userId,
      sessionUserName: input.sessionUserName,
      person: item.record.person,
      company: item.record.company,
      profile,
      facts: allFacts,
      tone: input.tone,
      apiKey: input.apiKey,
      metaApiKey: input.metaApiKey,
      fetchFn: input.fetchFn,
    });
    await store.saveDraft(userId, draft);
    createdAny = true;
    draftIds.push(draft.id);
    results.push({
      personId: item.personId,
      draftId: draft.id,
      error: null,
    });
  }

  return { results, draftIds };
}
