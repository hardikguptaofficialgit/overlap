import { randomUUID } from "node:crypto";
import { z } from "zod";
import { checkAiRateLimit } from "@/lib/ai/rate-limit";
import { suggestReplyWithAi } from "@/lib/ai/reply-suggest";
import { rewriteSentenceWithAi } from "@/lib/ai/rewrite";
import { suggestSubjectsWithAi } from "@/lib/ai/subjects";
import { getWhyFounderSummaryForUser } from "@/lib/ai/why-founder-service";
import { getAuthAdapter } from "@/lib/auth/adapter";
import { diffWords } from "@/lib/draft/diff";
import { factCheckDraft } from "@/lib/draft/factcheck";
import { buildAllowedFacts } from "@/lib/draft/facts";
import { generateDraftWithOptionalLlm } from "@/lib/draft/llm";
import { computeEmailConfidence } from "@/lib/email/confidence";
import { getEmailCostSummary } from "@/lib/email/cost";
import { normalizeDncEntry } from "@/lib/email/dnc";
import { syncGmailReplies } from "@/lib/email/reply-sync";
import {
  countSentTodayKolkata,
  getGmailDailyCap,
  getKolkataDayWindow,
} from "@/lib/email/send-policy";
import {
  preflightDraftGmailSend,
  sendDraftViaGmail,
} from "@/lib/email/send-service";
import { filterMatches } from "@/lib/filters";
import { CalendarError, listUpcoming } from "@/lib/integrations/calendar";
import {
  CALENDAR_EVENTS_SCOPE,
  GMAIL_SEND_SCOPE,
} from "@/lib/integrations/google";
import { listEnrichedMatchesForUser } from "@/lib/matches-service";
import {
  createFollowUpDraft,
  filterActiveDrafts,
  FollowUpError,
  loadUserBoardState,
  markDraftReplied,
  markDraftSent,
  moveDraftBackToDrafted,
} from "@/lib/outreach/board";
import {
  listUserProfileFacts,
  updateUserProfileFactsBatch,
} from "@/lib/profile/facts-service";
import {
  draftRegenerateRateLimiter,
  emailConfidenceRateLimiter,
  mcpTokenRateLimiter,
  replySyncRateLimiter,
} from "@/lib/rate-limit";
import type { OverlapStore } from "@/lib/store";
import {
  completeTask,
  enrichTasks,
  normalizeTaskDueAt,
  syncTaskToCalendar,
} from "@/lib/tasks/tasks";
import type { ApiToken, ApiTokenScope, Draft, Task } from "@/lib/types";
import {
  draftRewriteModeSchema,
  draftToneSchema,
  factKindSchema,
  routeIdSchema,
  taskKindSchema,
  taskStatusSchema,
} from "@/lib/validation";

export interface McpToolExecutionContext {
  userId: string;
  userName?: string | null;
  token: ApiToken;
  origin: string;
  store: OverlapStore;
  fetchFn?: typeof fetch;
  dailyCap?: number;
  signal?: AbortSignal;
}

async function resolveSessionUserName(
  ctx: McpToolExecutionContext
): Promise<string | null> {
  if (ctx.userName !== undefined) {
    return ctx.userName?.trim() || null;
  }
  try {
    const adapter = getAuthAdapter();
    const user = adapter.getUser ? await adapter.getUser(ctx.userId) : null;
    return user?.name?.trim() || null;
  } catch {
    return null;
  }
}

export interface McpToolSuccess {
  [x: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
}

export interface McpToolFailure {
  [x: string]: unknown;
  isError: true;
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
}

export type McpToolResult = McpToolSuccess | McpToolFailure;

export function mcpOk(payload: Record<string, unknown>): McpToolSuccess {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

export function mcpErr(
  code: string,
  message: string,
  extra?: Record<string, unknown>
): McpToolFailure {
  const payload: Record<string, unknown> = {
    code,
    message,
    ...(extra ?? {}),
  };
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function normalizeMcpErrorCode(code: string): string {
  if (code === "reconnect_required") {
    return "RECONNECT_REQUIRED";
  }
  return code;
}

function needsSettingsUrl(code: string): boolean {
  return (
    code === "GMAIL_NOT_CONNECTED" ||
    code === "CALENDAR_NOT_CONNECTED" ||
    code === "RECONNECT_REQUIRED"
  );
}

const paginationFields = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Page size (1-50, default 10)."),
  cursor: z
    .string()
    .trim()
    .max(64)
    .optional()
    .describe("Pagination cursor returned by the previous page."),
};

function paginateItems<T>(
  items: T[],
  limitInput?: number,
  cursorInput?: string
):
  | { ok: true; items: T[]; total: number; nextCursor: string | null }
  | { ok: false; error: McpToolFailure } {
  const limit = Math.min(50, Math.max(1, limitInput ?? 10));
  let offset = 0;
  if (cursorInput !== undefined && cursorInput !== "") {
    if (!/^\d+$/.test(cursorInput)) {
      return {
        ok: false,
        error: mcpErr("VALIDATION_ERROR", "Invalid pagination cursor."),
      };
    }
    offset = Number.parseInt(cursorInput, 10);
  }

  const slice = items.slice(offset, offset + limit);
  const nextOffset = offset + slice.length;
  const nextCursor = nextOffset < items.length ? String(nextOffset) : null;
  return {
    ok: true,
    items: slice,
    total: items.length,
    nextCursor,
  };
}

export interface McpToolDefinition<
  TSchema extends z.ZodObject<z.ZodRawShape> = z.ZodObject<z.ZodRawShape>,
> {
  name: string;
  scope: ApiTokenScope;
  description: string;
  paramsSummary: string;
  inputSchema: TSchema;
  execute: (
    args: z.infer<TSchema>,
    ctx: McpToolExecutionContext
  ) => Promise<McpToolResult>;
}

function defineTool<TSchema extends z.ZodObject<z.ZodRawShape>>(
  def: McpToolDefinition<TSchema>
): McpToolDefinition<z.ZodObject<z.ZodRawShape>> {
  return def as unknown as McpToolDefinition<z.ZodObject<z.ZodRawShape>>;
}

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  defineTool({
    name: "get_profile",
    scope: "read",
    description: "Get the current user's Overlap profile and saved background facts.",
    paramsSummary: "none",
    inputSchema: z.object({}),
    async execute(_args, ctx) {
      const [profile, facts] = await Promise.all([
        ctx.store.getProfile(ctx.userId),
        listUserProfileFacts(ctx.userId, ctx.store),
      ]);
      return mcpOk({ profile, facts });
    },
  }),

  defineTool({
    name: "update_profile_facts",
    scope: "draft",
    description:
      "Add or remove profile facts (education, company, skill, interest, location, other) and recompute matches.",
    paramsSummary: "add?: [{kind?, value}], remove?: [factIdOrValue]",
    inputSchema: z
      .object({
        add: z
          .array(
            z.object({
              kind: factKindSchema.optional(),
              value: z.string().trim().min(2).max(200),
            })
          )
          .max(50)
          .optional()
          .describe("Facts to add to your profile."),
        remove: z
          .array(z.string().trim().min(1).max(200))
          .max(50)
          .optional()
          .describe("Fact IDs (or exact fact values) to remove."),
      })
      .refine(
        (data) =>
          (data.add && data.add.length > 0) ||
          (data.remove && data.remove.length > 0),
        { message: "Provide at least one fact to add or remove." }
      ),
    async execute(args, ctx) {
      const result = await updateUserProfileFactsBatch({
        userId: ctx.userId,
        add: args.add,
        remove: args.remove,
        store: ctx.store,
      });
      return mcpOk({
        added: result.added,
        removedIds: result.removedIds,
        facts: result.facts,
      });
    },
  }),

  defineTool({
    name: "list_matches",
    scope: "read",
    description:
      "List ranked founder matches with optional stage, city, domain, and hiring filters.",
    paramsSummary: "limit?, cursor?, stage?, city?, domain?, hiring?",
    inputSchema: z.object({
      ...paginationFields,
      stage: z.string().trim().max(80).optional(),
      city: z.string().trim().max(80).optional(),
      domain: z.string().trim().max(80).optional(),
      hiring: z.boolean().optional(),
    }),
    async execute(args, ctx) {
      const result = await listEnrichedMatchesForUser(ctx.userId, ctx.store);
      let filtered = filterMatches(result.matches, {
        stage: args.stage,
        city: args.city,
        hiring: args.hiring,
      });

      if (args.domain) {
        const domainLower = args.domain.toLowerCase();
        filtered = filtered.filter(
          (m) =>
            m.company.sector.trim().toLowerCase() === domainLower ||
            m.company.website.toLowerCase().includes(domainLower)
        );
      }

      const page = paginateItems(filtered, args.limit, args.cursor);
      if (!page.ok) return page.error;
      return mcpOk({
        hasProfile: result.hasProfile,
        computedAt: result.computedAt,
        items: page.items,
        total: page.total,
        nextCursor: page.nextCursor,
      });
    },
  }),

  defineTool({
    name: "get_founder",
    scope: "read",
    description: "Get full profile details for a founder and their startup company.",
    paramsSummary: "personId",
    inputSchema: z.object({
      personId: routeIdSchema.describe("Founder ID (e.g. harshil-mathur)."),
    }),
    async execute(args, ctx) {
      const record = await ctx.store.getPerson(args.personId);
      if (!record) {
        return mcpErr("NOT_FOUND", "Founder not found.");
      }
      return mcpOk({ person: record.person, company: record.company });
    },
  }),

  defineTool({
    name: "get_company",
    scope: "read",
    description: "Get startup company details, signals, and associated founders.",
    paramsSummary: "companyId",
    inputSchema: z.object({
      companyId: routeIdSchema.describe("Company ID (e.g. razorpay)."),
    }),
    async execute(args, ctx) {
      const record = await ctx.store.getCompanyWithFounders(args.companyId);
      if (!record) {
        return mcpErr("NOT_FOUND", "Company not found.");
      }
      return mcpOk({ company: record.company, founders: record.founders });
    },
  }),

  defineTool({
    name: "why_this_founder",
    scope: "read",
    description:
      "Generate a grounded summary explaining why this founder overlaps with your background.",
    paramsSummary: "personId",
    inputSchema: z.object({
      personId: routeIdSchema,
    }),
    async execute(args, ctx) {
      const result = await getWhyFounderSummaryForUser({
        userId: ctx.userId,
        personId: args.personId,
        store: ctx.store,
        signal: ctx.signal,
      });
      if (!result.ok) {
        return mcpErr(result.code, result.message);
      }
      return mcpOk({
        personId: result.personId,
        summary: result.summary,
        engine: result.engine,
        cached: result.cached,
      });
    },
  }),

  defineTool({
    name: "find_email",
    scope: "read",
    description:
      "Check founder email address confidence (listed, MX-verified pattern, or unknown).",
    paramsSummary: "personId, recheck?",
    inputSchema: z.object({
      personId: routeIdSchema,
      recheck: z.boolean().optional(),
    }),
    async execute(args, ctx) {
      const limit = await emailConfidenceRateLimiter.check(ctx.userId);
      if (!limit.allowed) {
        return mcpErr(
          "RATE_LIMITED",
          `Too many email confidence checks. Try again in ${limit.retryAfterSeconds}s.`,
          { retryAfter: limit.retryAfterSeconds }
        );
      }
      const record = await ctx.store.getPerson(args.personId);
      if (!record) {
        return mcpErr("NOT_FOUND", "Founder not found.");
      }
      const confidence = await computeEmailConfidence({
        person: record.person,
        company: record.company,
        forceRefresh: Boolean(args.recheck),
      });
      return mcpOk({
        ...confidence,
        costPer1k: getEmailCostSummary(),
      });
    },
  }),

  defineTool({
    name: "create_draft",
    scope: "draft",
    description: "Create and save a grounded cold email draft for a founder.",
    paramsSummary: "personId, tone? (short|warm|bold)",
    inputSchema: z.object({
      personId: routeIdSchema,
      tone: draftToneSchema.optional(),
    }),
    async execute(args, ctx) {
      const personRecord = await ctx.store.getPerson(args.personId);
      if (!personRecord) {
        return mcpErr("NOT_FOUND", "Founder not found.");
      }
      const [profile, allFacts, sessionUserName] = await Promise.all([
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
        resolveSessionUserName(ctx),
      ]);
      const tone = args.tone ?? profile?.preferences?.preferredTone ?? "short";
      const generated = await generateDraftWithOptionalLlm({
        profile,
        sessionUserName,
        facts: allFacts,
        person: personRecord.person,
        company: personRecord.company,
        tone,
        seed: 0,
      });
      const now = new Date().toISOString();
      const draft: Draft = {
        id: randomUUID(),
        userId: ctx.userId,
        personId: personRecord.person.id,
        companyId: personRecord.company.id,
        toEmail: personRecord.person.email ?? null,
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
      await ctx.store.saveDraft(ctx.userId, draft);
      return mcpOk({ draft });
    },
  }),

  defineTool({
    name: "get_draft",
    scope: "read",
    description: "Get a saved draft with founder info, fact-check status, and diff.",
    paramsSummary: "draftId",
    inputSchema: z.object({
      draftId: routeIdSchema,
    }),
    async execute(args, ctx) {
      const draft = await ctx.store.getDraft(ctx.userId, args.draftId);
      if (!draft) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }
      const [personRecord, profile, allFacts, sessionUserName] = await Promise.all([
        ctx.store.getPerson(draft.personId),
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
        resolveSessionUserName(ctx),
      ]);
      const allowedFacts = personRecord
        ? buildAllowedFacts({
            profile,
            facts: allFacts,
            person: personRecord.person,
            company: personRecord.company,
            sessionUserName,
          })
        : [];
      const factCheck = factCheckDraft({
        body: draft.body,
        allowedFacts,
        generatedSentences: draft.generatedSentences,
      });
      const diff = diffWords(draft.generatedBody ?? draft.body, draft.body);
      return mcpOk({
        draft,
        person: personRecord?.person ?? null,
        company: personRecord?.company ?? null,
        factCheck,
        diff,
      });
    },
  }),

  defineTool({
    name: "list_drafts",
    scope: "read",
    description: "List the user's saved email drafts sorted by most recently updated.",
    paramsSummary: "limit?, cursor?",
    inputSchema: z.object({
      ...paginationFields,
    }),
    async execute(args, ctx) {
      const [drafts, people, profile, allFacts, sessionUserName] = await Promise.all([
        ctx.store.listDrafts(ctx.userId),
        ctx.store.listPeople(),
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
        resolveSessionUserName(ctx),
      ]);
      const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
      const sorted = filterActiveDrafts(drafts, peopleMap).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );

      const page = paginateItems(sorted, args.limit, args.cursor);
      if (!page.ok) return page.error;

      const items = page.items.map((draft) => {
        const personRecord = peopleMap.get(draft.personId);
        const factCheck = personRecord
          ? factCheckDraft({
              body: draft.body,
              allowedFacts: buildAllowedFacts({
                profile,
                facts: allFacts,
                person: personRecord.person,
                company: personRecord.company,
                sessionUserName,
              }),
              generatedSentences: draft.generatedSentences,
            })
          : null;
        return {
          ...draft,
          person: personRecord?.person ?? null,
          company: personRecord?.company ?? null,
          factCheck: factCheck
            ? {
                allBacked: factCheck.allBacked,
                unsupportedCount: factCheck.unsupportedCount,
                pillLabel: factCheck.pillLabel,
              }
            : null,
        };
      });

      return mcpOk({ items, total: page.total, nextCursor: page.nextCursor });
    },
  }),

  defineTool({
    name: "update_draft",
    scope: "draft",
    description: "Update a draft's subject, body, or recipient email address.",
    paramsSummary: "draftId, subject?, body?, to?",
    inputSchema: z
      .object({
        draftId: routeIdSchema,
        subject: z.string().trim().max(300).optional(),
        body: z.string().max(10_000).optional(),
        to: z
          .union([z.string().trim().email().max(200), z.literal(""), z.null()])
          .optional(),
      })
      .refine(
        (data) =>
          data.subject !== undefined ||
          data.body !== undefined ||
          data.to !== undefined,
        { message: "Provide subject, body, or to to update." }
      ),
    async execute(args, ctx) {
      const existing = await ctx.store.getDraft(ctx.userId, args.draftId);
      if (!existing) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }
      const nextTo =
        args.to === undefined
          ? existing.toEmail
          : args.to === null || args.to === ""
            ? null
            : args.to;

      const updated: Draft = {
        ...existing,
        toEmail: nextTo,
        subject: args.subject !== undefined ? args.subject : existing.subject,
        body: args.body !== undefined ? args.body : existing.body,
        updatedAt: new Date().toISOString(),
      };
      await ctx.store.saveDraft(ctx.userId, updated);

      const [personRecord, profile, allFacts, sessionUserName] = await Promise.all([
        ctx.store.getPerson(updated.personId),
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
        resolveSessionUserName(ctx),
      ]);
      const allowedFacts = personRecord
        ? buildAllowedFacts({
            profile,
            facts: allFacts,
            person: personRecord.person,
            company: personRecord.company,
            sessionUserName,
          })
        : [];
      const factCheck = factCheckDraft({
        body: updated.body,
        allowedFacts,
        generatedSentences: updated.generatedSentences,
      });
      const diff = diffWords(updated.generatedBody ?? updated.body, updated.body);
      return mcpOk({ draft: updated, factCheck, diff });
    },
  }),

  defineTool({
    name: "rewrite_sentence",
    scope: "draft",
    description:
      "Rewrite a single sentence from a draft in shorter, warmer, or more specific style while preserving grounded facts.",
    paramsSummary: "draftId, sentence, mode (shorter|warmer|more specific)",
    inputSchema: z.object({
      draftId: routeIdSchema,
      sentence: z.string().trim().min(1).max(1000),
      mode: draftRewriteModeSchema,
    }),
    async execute(args, ctx) {
      const rateLimited = await checkAiRateLimit(
        ctx.userId,
        "sentence rewrites"
      );
      if (rateLimited) {
        return mcpErr("RATE_LIMITED", "AI rate limit exceeded. Try again later.");
      }
      const draft = await ctx.store.getDraft(ctx.userId, args.draftId);
      if (!draft) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }
      const [personRecord, profile, allFacts, sessionUserName] = await Promise.all([
        ctx.store.getPerson(draft.personId),
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
        resolveSessionUserName(ctx),
      ]);
      if (!personRecord) {
        return mcpErr("NOT_FOUND", "Founder not found.");
      }
      const allowedFacts = buildAllowedFacts({
        profile,
        facts: allFacts,
        person: personRecord.person,
        company: personRecord.company,
        sessionUserName,
      });
      const result = await rewriteSentenceWithAi({
        sentence: args.sentence,
        mode: args.mode,
        allowedFacts,
        signal: ctx.signal,
      });
      return mcpOk(result as unknown as Record<string, unknown>);
    },
  }),

  defineTool({
    name: "suggest_subjects",
    scope: "draft",
    description: "Suggest 3 grounded subject lines for a draft.",
    paramsSummary: "draftId",
    inputSchema: z.object({
      draftId: routeIdSchema,
    }),
    async execute(args, ctx) {
      const rateLimited = await checkAiRateLimit(
        ctx.userId,
        "subject suggestions"
      );
      if (rateLimited) {
        return mcpErr("RATE_LIMITED", "AI rate limit exceeded. Try again later.");
      }
      const draft = await ctx.store.getDraft(ctx.userId, args.draftId);
      if (!draft) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }
      const [personRecord, profile, allFacts] = await Promise.all([
        ctx.store.getPerson(draft.personId),
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
      ]);
      if (!personRecord) {
        return mcpErr("NOT_FOUND", "Founder not found.");
      }
      const result = await suggestSubjectsWithAi({
        profile,
        facts: allFacts,
        person: personRecord.person,
        company: personRecord.company,
        currentSubject: draft.subject,
        body: draft.body,
        signal: ctx.signal,
      });
      return mcpOk({ subjects: result.subjects, engine: result.engine });
    },
  }),

  defineTool({
    name: "fact_check_draft",
    scope: "read",
    description:
      "Verify that every sentence in a draft is grounded in saved profile or founder facts.",
    paramsSummary: "draftId",
    inputSchema: z.object({
      draftId: routeIdSchema,
    }),
    async execute(args, ctx) {
      const draft = await ctx.store.getDraft(ctx.userId, args.draftId);
      if (!draft) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }
      const [personRecord, profile, allFacts, sessionUserName] = await Promise.all([
        ctx.store.getPerson(draft.personId),
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
        resolveSessionUserName(ctx),
      ]);
      const allowedFacts = personRecord
        ? buildAllowedFacts({
            profile,
            facts: allFacts,
            person: personRecord.person,
            company: personRecord.company,
            sessionUserName,
          })
        : [];
      const factCheck = factCheckDraft({
        body: draft.body,
        allowedFacts,
        generatedSentences: draft.generatedSentences,
      });
      return mcpOk({
        draftId: draft.id,
        allBacked: factCheck.allBacked,
        unsupportedCount: factCheck.unsupportedCount,
        pillLabel: factCheck.pillLabel,
        sentences: factCheck.sentences,
      });
    },
  }),

  defineTool({
    name: "send_email",
    scope: "send",
    description:
      "Send a fact-checked draft through Gmail (in auto mode) or queue an approval request (in ask mode).",
    paramsSummary: "draftId, to, idempotencyKey",
    inputSchema: z.object({
      draftId: routeIdSchema,
      to: z.string().trim().min(1).max(200),
      idempotencyKey: z.string().trim().min(1).max(128),
    }),
    async execute(args, ctx) {
      const settings = await ctx.store.getUserSettings(ctx.userId);
      const settingsUrl = `${ctx.origin}/settings`;

      if (settings.agentMode === "ask") {
        const { draft, decision } = await preflightDraftGmailSend({
          userId: ctx.userId,
          draftId: args.draftId,
          to: args.to,
          idempotencyKey: args.idempotencyKey,
          store: ctx.store,
          dailyCap: ctx.dailyCap,
        });

        if (!decision.ok) {
          const code = normalizeMcpErrorCode(decision.code);
          const extra: Record<string, unknown> = {};
          if (decision.resetAt) extra.resetAt = decision.resetAt;
          if (decision.unsupportedSentences) {
            extra.unsupportedSentences = decision.unsupportedSentences;
          }
          if (decision.matchedEntry) extra.matchedEntry = decision.matchedEntry;
          if (needsSettingsUrl(code)) extra.settingsUrl = settingsUrl;
          return mcpErr(code, decision.message, extra);
        }

        if (decision.duplicate) {
          return mcpOk({
            status: "sent",
            duplicate: true,
            ...decision.record,
          });
        }

        const existingPending = await ctx.store.listPendingSends(ctx.userId);
        const matchPending = existingPending.find(
          (item) =>
            item.status === "pending" &&
            (item.idempotencyKey === args.idempotencyKey ||
              item.draftId === args.draftId)
        );
        const approveUrl = `${ctx.origin}/settings#agent-requests`;
        if (matchPending) {
          return mcpOk({
            status: "pending_approval",
            pendingSendId: matchPending.id,
            approveUrl,
            draftId: matchPending.draftId,
            to: matchPending.to,
            subject: matchPending.subject,
            duplicate: true,
          });
        }

        const pendingSend = await ctx.store.savePendingSend(ctx.userId, {
          id: randomUUID(),
          userId: ctx.userId,
          draftId: draft!.id,
          to: decision.to,
          subject: draft!.subject,
          createdAt: new Date().toISOString(),
          status: "pending",
          tokenId: ctx.token.id,
          idempotencyKey: args.idempotencyKey,
        });

        return mcpOk({
          status: "pending_approval",
          pendingSendId: pendingSend.id,
          approveUrl,
          draftId: pendingSend.draftId,
          to: pendingSend.to,
          subject: pendingSend.subject,
        });
      }

      const result = await sendDraftViaGmail({
        userId: ctx.userId,
        draftId: args.draftId,
        to: args.to,
        confirm: true,
        idempotencyKey: args.idempotencyKey,
        origin: ctx.origin,
        store: ctx.store,
        fetchFn: ctx.fetchFn,
        dailyCap: ctx.dailyCap,
      });

      if (!result.ok) {
        const code = normalizeMcpErrorCode(result.code);
        const extra: Record<string, unknown> = {};
        if (result.resetAt) extra.resetAt = result.resetAt;
        if (result.retryAfterSeconds !== undefined) {
          extra.retryAfter = result.retryAfterSeconds;
        }
        if (result.unsupportedSentences) {
          extra.unsupportedSentences = result.unsupportedSentences;
        }
        if (result.matchedEntry) extra.matchedEntry = result.matchedEntry;
        if (needsSettingsUrl(code)) extra.settingsUrl = settingsUrl;
        return mcpErr(code, result.message, extra);
      }

      if (result.duplicate) {
        return mcpOk({
          status: "sent",
          duplicate: true,
          ...result.record,
        });
      }

      return mcpOk({
        status: "sent",
        duplicate: false,
        draftId: result.draftId,
        gmailMessageId: result.gmailMessageId,
        threadId: result.threadId,
        to: result.to,
        sentAt: result.sentAt,
        idempotencyKey: result.idempotencyKey,
      });
    },
  }),

  defineTool({
    name: "list_pending_sends",
    scope: "read",
    description:
      "List pending and resolved outbound email requests created by AI agents.",
    paramsSummary: "status?, limit?, cursor?",
    inputSchema: z.object({
      status: z
        .enum(["pending", "approved", "rejected", "sent", "failed"])
        .optional(),
      ...paginationFields,
    }),
    async execute(args, ctx) {
      let items = await ctx.store.listPendingSends(ctx.userId);
      if (args.status) {
        items = items.filter((item) => item.status === args.status);
      }
      const page = paginateItems(items, args.limit, args.cursor);
      if (!page.ok) return page.error;
      return mcpOk({
        items: page.items,
        total: page.total,
        nextCursor: page.nextCursor,
      });
    },
  }),

  defineTool({
    name: "get_send_status",
    scope: "read",
    description:
      "Get daily Gmail send cap used/left, agent send mode, and Google connection status.",
    paramsSummary: "none",
    inputSchema: z.object({}),
    async execute(_args, ctx) {
      const [settings, integration, sentEmails] = await Promise.all([
        ctx.store.getUserSettings(ctx.userId),
        ctx.store.getIntegration(ctx.userId, "google"),
        ctx.store.listSentEmails(ctx.userId),
      ]);
      const cap = ctx.dailyCap ?? getGmailDailyCap();
      const used = countSentTodayKolkata(sentEmails);
      const left = Math.max(0, cap - used);
      const { resetAt } = getKolkataDayWindow();

      const gmailConnected = Boolean(
        integration &&
          integration.status === "connected" &&
          integration.grantedScopes.includes(GMAIL_SEND_SCOPE)
      );
      const calendarConnected = Boolean(
        integration &&
          integration.status === "connected" &&
          integration.grantedScopes.includes(CALENDAR_EVENTS_SCOPE)
      );
      return mcpOk({
        cap,
        used,
        left,
        resetAt,
        agentMode: settings.agentMode,
        gmailConnected,
        gmailRevoked: integration?.status === "revoked",
        calendarConnected,
        googleEmail: integration?.googleEmail ?? null,
        settingsUrl: `${ctx.origin}/settings`,
      });
    },
  }),

  defineTool({
    name: "get_board",
    scope: "read",
    description: "Get the 3-column outreach board (drafted, sent, replied) and counts.",
    paramsSummary: "none",
    inputSchema: z.object({}),
    async execute(_args, ctx) {
      const board = await loadUserBoardState(ctx.userId, ctx.store);
      return mcpOk(board as unknown as Record<string, unknown>);
    },
  }),

  defineTool({
    name: "move_card",
    scope: "draft",
    description: "Move a draft card between drafted, sent, and replied board columns.",
    paramsSummary: "draftId, column (drafted|sent|replied), note?",
    inputSchema: z.object({
      draftId: routeIdSchema,
      column: z.enum(["drafted", "sent", "replied"]),
      note: z.string().trim().max(280).optional(),
    }),
    async execute(args, ctx) {
      let result:
        | Awaited<ReturnType<typeof markDraftSent>>
        | Awaited<ReturnType<typeof markDraftReplied>>
        | Awaited<ReturnType<typeof moveDraftBackToDrafted>> = null;

      if (args.column === "sent") {
        result = await markDraftSent({
          store: ctx.store,
          userId: ctx.userId,
          draftId: args.draftId,
          note: args.note ?? "",
          origin: ctx.origin,
          fetchFn: ctx.fetchFn,
        });
      } else if (args.column === "replied") {
        result = await markDraftReplied({
          store: ctx.store,
          userId: ctx.userId,
          draftId: args.draftId,
          note: args.note ?? "",
          fetchFn: ctx.fetchFn,
        });
      } else {
        result = await moveDraftBackToDrafted({
          store: ctx.store,
          userId: ctx.userId,
          draftId: args.draftId,
          note: args.note ?? "",
          fetchFn: ctx.fetchFn,
        });
      }

      if (!result) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }

      const board = await loadUserBoardState(ctx.userId, ctx.store);
      return mcpOk({ draft: result.draft, event: result.event, board });
    },
  }),

  defineTool({
    name: "sync_replies",
    scope: "draft",
    description: "Sync Gmail thread replies and update replied cards on the board.",
    paramsSummary: "none",
    inputSchema: z.object({}),
    async execute(_args, ctx) {
      const limit = await replySyncRateLimiter.check(ctx.userId);
      if (!limit.allowed) {
        return mcpErr(
          "RATE_LIMITED",
          `Reply sync runs at most once every 30s. Try again in ${limit.retryAfterSeconds}s.`,
          { retryAfter: limit.retryAfterSeconds }
        );
      }

      const integration = await ctx.store.getIntegration(ctx.userId, "google");
      const result = await syncGmailReplies({
        userId: ctx.userId,
        userEmail: integration?.googleEmail ?? null,
        store: ctx.store,
        fetchFn: ctx.fetchFn,
      });

      if (!result.ok) {
        const code = normalizeMcpErrorCode(result.code ?? "SYNC_FAILED");
        const message =
          code === "GMAIL_NOT_CONNECTED"
            ? "Connect Gmail in Settings to sync replies."
            : code === "RECONNECT_REQUIRED"
              ? "Gmail connection expired or was revoked. Reconnect in Settings."
              : "Could not sync replies from Gmail right now.";
        return mcpErr(
          code,
          message,
          needsSettingsUrl(code)
            ? { settingsUrl: `${ctx.origin}/settings` }
            : undefined
        );
      }

      const board = await loadUserBoardState(ctx.userId, ctx.store);
      return mcpOk({
        synced: true,
        repliesFound: result.repliesFound,
        checked: result.checked,
        deletedThreads: result.deletedThreads,
        lastReplySyncAt: result.lastReplySyncAt,
        board,
      });
    },
  }),

  defineTool({
    name: "write_follow_up",
    scope: "draft",
    description: "Generate and save a grounded Day-3 or Day-7 follow-up draft.",
    paramsSummary: "draftId, day? (3|7)",
    inputSchema: z.object({
      draftId: routeIdSchema,
      day: z.union([z.literal(3), z.literal(7)]).optional(),
    }),
    async execute(args, ctx) {
      const limit = await draftRegenerateRateLimiter.check(ctx.userId);
      if (!limit.allowed) {
        return mcpErr(
          "RATE_LIMITED",
          `Too many follow-up draft requests. Try again in ${limit.retryAfterSeconds}s.`,
          { retryAfter: limit.retryAfterSeconds }
        );
      }
      const aiRateLimited = await checkAiRateLimit(
        ctx.userId,
        "follow-up draft requests"
      );
      if (aiRateLimited) {
        return mcpErr("RATE_LIMITED", "AI rate limit exceeded. Try again later.");
      }

      const sessionUserName = await resolveSessionUserName(ctx);
      let created: Awaited<ReturnType<typeof createFollowUpDraft>>;
      try {
        created = await createFollowUpDraft({
          store: ctx.store,
          userId: ctx.userId,
          draftId: args.draftId,
          day: args.day,
          sessionUserName,
          signal: ctx.signal,
        });
      } catch (err) {
        if (err instanceof FollowUpError) {
          return mcpErr(err.code, err.message);
        }
        throw err;
      }
      if (!created) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }
      const board = await loadUserBoardState(ctx.userId, ctx.store);
      return mcpOk({
        followUpDraft: created.followUpDraft,
        event: created.event,
        factCheck: created.factCheck,
        day: created.day,
        engine: created.followUpDraft.engine ?? "rules",
        board,
      });
    },
  }),

  defineTool({
    name: "suggest_reply",
    scope: "draft",
    description: "Draft a grounded suggested response to a founder's email reply.",
    paramsSummary: "draftId, replyText",
    inputSchema: z.object({
      draftId: routeIdSchema,
      replyText: z.string().trim().min(1).max(4000),
    }),
    async execute(args, ctx) {
      const rateLimited = await checkAiRateLimit(
        ctx.userId,
        "reply suggestions"
      );
      if (rateLimited) {
        return mcpErr("RATE_LIMITED", "AI rate limit exceeded. Try again later.");
      }
      const draft = await ctx.store.getDraft(ctx.userId, args.draftId);
      if (!draft) {
        return mcpErr("NOT_FOUND", "Draft not found.");
      }
      const [personRecord, profile, allFacts, sessionUserName] = await Promise.all([
        ctx.store.getPerson(draft.personId),
        ctx.store.getProfile(ctx.userId),
        ctx.store.listFacts(ctx.userId),
        resolveSessionUserName(ctx),
      ]);
      if (!personRecord) {
        return mcpErr("NOT_FOUND", "Founder not found.");
      }
      const result = await suggestReplyWithAi({
        replyText: args.replyText,
        originalSubject: draft.subject,
        originalBody: draft.body,
        profile,
        sessionUserName,
        facts: allFacts,
        person: personRecord.person,
        company: personRecord.company,
        signal: ctx.signal,
      });
      return mcpOk({
        subject: result.subject,
        body: result.body,
        engine: result.engine,
        factCheck: result.factCheck,
      });
    },
  }),

  defineTool({
    name: "list_tasks",
    scope: "read",
    description: "List follow-up and custom outreach tasks, optionally filtered by status.",
    paramsSummary: "status? (open|done), limit?, cursor?",
    inputSchema: z.object({
      status: taskStatusSchema.optional(),
      ...paginationFields,
    }),
    async execute(args, ctx) {
      const [tasks, drafts, people] = await Promise.all([
        ctx.store.listTasks(ctx.userId),
        ctx.store.listDrafts(ctx.userId),
        ctx.store.listPeople(),
      ]);
      const filtered = args.status
        ? tasks.filter((t) => t.status === args.status)
        : tasks;
      const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
      const enriched = enrichTasks({ tasks: filtered, drafts, peopleMap });
      const page = paginateItems(enriched, args.limit, args.cursor);
      if (!page.ok) return page.error;
      return mcpOk({
        items: page.items,
        total: page.total,
        nextCursor: page.nextCursor,
      });
    },
  }),

  defineTool({
    name: "create_task",
    scope: "draft",
    description: "Create a follow-up or custom task with a due date.",
    paramsSummary: "title, dueAt, notes?, kind?, draftId?, personId?",
    inputSchema: z.object({
      title: z.string().trim().min(1).max(200),
      dueAt: z.string().trim().min(1).max(64),
      notes: z.string().trim().max(1000).optional(),
      kind: taskKindSchema.optional(),
      draftId: routeIdSchema.optional(),
      personId: routeIdSchema.optional(),
    }),
    async execute(args, ctx) {
      const dueAtIso = normalizeTaskDueAt(args.dueAt);
      if (!dueAtIso) {
        return mcpErr(
          "VALIDATION_ERROR",
          "Provide a valid due date (YYYY-MM-DD or ISO timestamp)."
        );
      }

      const draftId = args.draftId ?? null;
      let personId = args.personId ?? null;
      let draft = null;
      if (draftId) {
        draft = await ctx.store.getDraft(ctx.userId, draftId);
        if (!draft) {
          return mcpErr("NOT_FOUND", "Draft not found.");
        }
        if (!personId) {
          personId = draft.personId;
        }
      }

      const personRecord = personId
        ? await ctx.store.getPerson(personId)
        : null;
      if (personId && !personRecord) {
        return mcpErr("NOT_FOUND", "Founder not found.");
      }

      const task: Task = {
        id: randomUUID(),
        userId: ctx.userId,
        draftId,
        personId,
        title: args.title,
        notes: args.notes ?? "",
        dueAt: dueAtIso,
        kind: args.kind ?? "custom",
        status: "open",
        calendarEventId: null,
        calendarSyncedAt: null,
        createdAt: new Date().toISOString(),
      };
      const saved = await ctx.store.saveTask(ctx.userId, task);
      return mcpOk({
        task: {
          ...saved,
          personName: personRecord?.person.name ?? null,
          companyName: personRecord?.company.name ?? null,
          draftSubject: draft?.subject?.trim() || null,
        },
      });
    },
  }),

  defineTool({
    name: "complete_task",
    scope: "draft",
    description: "Mark an outreach task as done.",
    paramsSummary: "taskId",
    inputSchema: z.object({
      taskId: routeIdSchema,
    }),
    async execute(args, ctx) {
      const updated = await completeTask({
        store: ctx.store,
        userId: ctx.userId,
        taskId: args.taskId,
        fetchFn: ctx.fetchFn,
      });
      if (!updated) {
        return mcpErr("NOT_FOUND", "Task not found.");
      }
      return mcpOk({ task: updated });
    },
  }),

  defineTool({
    name: "add_task_to_calendar",
    scope: "calendar",
    description:
      "Add or update a 15-minute Google Calendar reminder for an outreach task.",
    paramsSummary: "taskId",
    inputSchema: z.object({
      taskId: routeIdSchema,
    }),
    async execute(args, ctx) {
      const task = await ctx.store.getTask(ctx.userId, args.taskId);
      if (!task) {
        return mcpErr("NOT_FOUND", "Task not found.");
      }
      try {
        const result = await syncTaskToCalendar({
          store: ctx.store,
          userId: ctx.userId,
          task,
          origin: ctx.origin,
          fetchFn: ctx.fetchFn,
        });
        return mcpOk({
          task: result.task,
          event: result.event,
          action: result.action,
        });
      } catch (err) {
        if (err instanceof CalendarError) {
          const code = normalizeMcpErrorCode(err.code);
          return mcpErr(
            code,
            err.message,
            needsSettingsUrl(code)
              ? { settingsUrl: `${ctx.origin}/settings` }
              : undefined
          );
        }
        return mcpErr(
          "CALENDAR_API_FAILED",
          "Could not sync this task to Google Calendar."
        );
      }
    },
  }),

  defineTool({
    name: "list_calendar_events",
    scope: "calendar",
    description:
      "List upcoming Google Calendar events for the next 14 days.",
    paramsSummary: "limit?, cursor?",
    inputSchema: z.object({
      ...paginationFields,
    }),
    async execute(args, ctx) {
      try {
        const events = await listUpcoming({
          userId: ctx.userId,
          store: ctx.store,
          fetchFn: ctx.fetchFn,
        });
        const page = paginateItems(events, args.limit, args.cursor);
        if (!page.ok) return page.error;
        return mcpOk({
          items: page.items,
          total: page.total,
          nextCursor: page.nextCursor,
        });
      } catch (err) {
        if (err instanceof CalendarError) {
          const code = normalizeMcpErrorCode(err.code);
          return mcpErr(
            code,
            err.message,
            needsSettingsUrl(code)
              ? { settingsUrl: `${ctx.origin}/settings` }
              : undefined
          );
        }
        return mcpErr(
          "CALENDAR_API_FAILED",
          "Could not load Google Calendar events right now."
        );
      }
    },
  }),

  defineTool({
    name: "list_do_not_contact",
    scope: "read",
    description: "List blocked emails and @domains in the user's do-not-contact list.",
    paramsSummary: "limit?, cursor?",
    inputSchema: z.object({
      ...paginationFields,
    }),
    async execute(args, ctx) {
      const entries = await ctx.store.listDoNotContact(ctx.userId);
      const page = paginateItems(entries, args.limit, args.cursor);
      if (!page.ok) return page.error;
      return mcpOk({
        items: page.items,
        total: page.total,
        nextCursor: page.nextCursor,
      });
    },
  }),

  defineTool({
    name: "add_do_not_contact",
    scope: "draft",
    description:
      "Add an email address or @domain to the user's do-not-contact blocklist.",
    paramsSummary: "entry, note?",
    inputSchema: z.object({
      entry: z.string().trim().min(3).max(200),
      note: z.string().trim().max(200).optional(),
    }),
    async execute(args, ctx) {
      const normalized = normalizeDncEntry(args.entry);
      if (!normalized) {
        return mcpErr(
          "VALIDATION_ERROR",
          "Enter a valid email address (name@company.com) or domain (@company.com)."
        );
      }
      const saved = await ctx.store.saveDoNotContact(ctx.userId, {
        id: randomUUID(),
        userId: ctx.userId,
        entry: normalized.entry,
        kind: normalized.kind,
        reason: args.note?.trim() || null,
        createdAt: new Date().toISOString(),
      });
      return mcpOk({ entry: saved });
    },
  }),

  defineTool({
    name: "remove_do_not_contact",
    scope: "draft",
    description:
      "Remove an email address or @domain (or entry ID) from the do-not-contact list.",
    paramsSummary: "entry",
    inputSchema: z.object({
      entry: z.string().trim().min(1).max(200),
    }),
    async execute(args, ctx) {
      const entries = await ctx.store.listDoNotContact(ctx.userId);
      const normalized = normalizeDncEntry(args.entry);
      const lowerRaw = args.entry.trim().toLowerCase();
      const target =
        entries.find((item) => item.id === args.entry.trim()) ??
        entries.find(
          (item) =>
            item.entry === (normalized?.entry ?? lowerRaw) ||
            item.entry === lowerRaw
        );
      if (!target) {
        return mcpErr("NOT_FOUND", "Do-not-contact entry not found.");
      }
      await ctx.store.deleteDoNotContact(ctx.userId, target.id);
      return mcpOk({ removed: true, id: target.id, entry: target.entry });
    },
  }),
];

/**
 * Runs scope enforcement, per-token rate limiting (60/min), and safe error handling
 * around an MCP tool execution.
 */
export async function runMcpToolCall(
  def: McpToolDefinition,
  args: Record<string, unknown>,
  ctx: McpToolExecutionContext
): Promise<McpToolResult> {
  if (!ctx.token.scopes.includes(def.scope)) {
    return mcpErr(
      "FORBIDDEN_SCOPE",
      `This token lacks the "${def.scope}" scope required for ${def.name}.`
    );
  }

  const limit = await mcpTokenRateLimiter.check(ctx.token.id);
  if (!limit.allowed) {
    return mcpErr(
      "RATE_LIMITED",
      `Token rate limit exceeded (60 calls/min). Retry in ${limit.retryAfterSeconds}s.`,
      { retryAfter: limit.retryAfterSeconds }
    );
  }

  try {
    return await def.execute(args, ctx);
  } catch (err) {
    console.error(
      `[mcp] tool "${def.name}" failed:`,
      err instanceof Error ? err.message : String(err)
    );
    return mcpErr("INTERNAL_ERROR", "Tool execution failed.");
  }
}
