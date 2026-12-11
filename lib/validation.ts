import { z } from "zod";
import { FACT_KINDS, cleanFactValue } from "./extract";

export const MAX_PDF_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_CV_TEXT_CHARS = 200_000;
export const ALLOWED_PDF_MIMES = new Set([
  "application/pdf",
  "application/x-pdf",
  "",
]);

export const factKindSchema = z.enum(FACT_KINDS);
export const factSourceSchema = z.enum(["cv", "answer", "manual"]);
export const draftToneSchema = z.enum(["short", "warm", "bold"]);
export const preferredStageSchema = z.enum(["early", "growth", "late"]);

export const profilePreferencesSchema = z.object({
  targetRoles: z
    .array(z.string().trim().min(1).max(60))
    .max(12)
    .optional()
    .default([])
    .transform((items) => Array.from(new Set(items))),
  preferredStage: z
    .union([preferredStageSchema, z.literal("")])
    .optional()
    .default(""),
  workMode: z
    .string()
    .transform((val) => val.trim().slice(0, 80))
    .optional()
    .default(""),
  preferredTone: draftToneSchema.optional(),
});

const optionalShortText = (max: number) =>
  z
    .string()
    .transform((value) => value.trim().slice(0, max))
    .optional()
    .default("");

export const profileAnswersSchema = z
  .object({
    hometown: optionalShortText(120),
    collegeCity: optionalShortText(120),
    activities: optionalShortText(1000),
    interests: optionalShortText(1000),
    targetSectors: z
      .array(z.string().trim().min(1).max(80))
      .max(30)
      .optional()
      .default([])
      .transform((items) => Array.from(new Set(items))),
  })
  .optional()
  .default({
    hometown: "",
    collegeCity: "",
    activities: "",
    interests: "",
    targetSectors: [],
  });

export const profileFactInputSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  kind: z.string().optional(),
  label: z.string().optional(),
  value: z.string().max(300),
  source: z.string().optional(),
  createdAt: z.string().trim().min(1).max(64).optional(),
});

export const profilePutSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(120, "Name must be 120 characters or fewer."),
  email: z
    .union([
      z.literal(null),
      z.literal(""),
      z.string().trim().email("Please enter a valid email address.").max(200),
    ])
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null)),
  headline: z.string().trim().max(200).optional(),
  proofOfWork: z.string().trim().max(1000).optional().default(""),
  cvText: z
    .string()
    .optional()
    .default("")
    .transform((val) => val.slice(0, MAX_CV_TEXT_CHARS)),
  answers: profileAnswersSchema,
  preferences: profilePreferencesSchema.optional(),
  facts: z.array(profileFactInputSchema).max(200).optional().default([]),
});

const cleanedFactValueSchema = z
  .string()
  .transform((value) => cleanFactValue(value))
  .refine((value) => value.length >= 2, {
    message: "Fact value must be at least 2 characters.",
  });

const normalizedActionSchema = z.preprocess((raw) => {
  if (raw === undefined || raw === null || raw === "") return "add";
  if (typeof raw !== "string") return raw;
  const lower = raw.trim().toLowerCase();
  if (lower === "update") return "edit";
  if (lower === "delete") return "remove";
  return lower;
}, z.enum(["add", "edit", "remove"]));

export const factAddSchema = z.object({
  action: z.literal("add"),
  kind: factKindSchema.optional(),
  label: factKindSchema.optional(),
  value: cleanedFactValueSchema,
  source: factSourceSchema.optional().default("manual"),
});

export const factEditSchema = z.object({
  action: z.literal("edit"),
  id: z.string().trim().min(1, "Fact id is required.").max(120),
  kind: factKindSchema.optional(),
  label: factKindSchema.optional(),
  value: cleanedFactValueSchema,
});

export const factRemoveSchema = z.object({
  action: z.literal("remove"),
  id: z.string().trim().min(1, "Fact id is required.").max(120),
});

export function parseFactActionPayload(raw: unknown) {
  if (typeof raw !== "object" || raw === null) {
    return {
      success: false as const,
      message: "Request body must be a JSON object.",
    };
  }
  const obj = raw as Record<string, unknown>;
  const actionResult = normalizedActionSchema.safeParse(obj.action);
  if (!actionResult.success) {
    return {
      success: false as const,
      message: `Unsupported action "${String(obj.action)}".`,
    };
  }

  const normalized = { ...obj, action: actionResult.data };
  if (actionResult.data === "add") {
    const parsed = factAddSchema.safeParse(normalized);
    if (!parsed.success) {
      return {
        success: false as const,
        message: parsed.error.issues[0]?.message ?? "Invalid fact payload.",
      };
    }
    return { success: true as const, data: parsed.data };
  }

  if (actionResult.data === "edit") {
    const parsed = factEditSchema.safeParse(normalized);
    if (!parsed.success) {
      return {
        success: false as const,
        message: parsed.error.issues[0]?.message ?? "Invalid fact edit payload.",
      };
    }
    return { success: true as const, data: parsed.data };
  }

  const parsed = factRemoveSchema.safeParse(normalized);
  if (!parsed.success) {
    return {
      success: false as const,
      message:
        parsed.error.issues[0]?.message ?? "Invalid fact removal payload.",
    };
  }
  return { success: true as const, data: parsed.data };
}

export const parseCvJsonSchema = z.object({
  text: z
    .string()
    .transform((val) => val.slice(0, MAX_CV_TEXT_CHARS).trim())
    .refine((val) => val.length > 0, {
      message: "Provide non-empty CV text.",
    }),
});

export const parseCvMultipartMetaSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "File name is required.")
    .max(255, "File name is too long.")
    .refine((name) => name.toLowerCase().endsWith(".pdf"), {
      message: "Only .pdf files are supported.",
    }),
  type: z
    .string()
    .trim()
    .toLowerCase()
    .refine((type) => ALLOWED_PDF_MIMES.has(type), {
      message: "Unsupported file type. Please upload a PDF file.",
    }),
  size: z
    .number()
    .int()
    .positive("Uploaded PDF file is empty.")
    .max(MAX_PDF_BYTES, "PDF file must be 4 MB or smaller."),
});

const booleanParamSchema = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => {
    if (typeof value === "boolean") return value;
    if (!value) return false;
    const lower = value.trim().toLowerCase();
    return lower === "1" || lower === "true" || lower === "yes";
  });

export const browseQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(120)
    .optional()
    .default(""),
  sector: z
    .string()
    .trim()
    .max(80)
    .optional()
    .default(""),
  city: z
    .string()
    .trim()
    .max(80)
    .optional()
    .default(""),
});

export const filterQuerySchema = browseQuerySchema.extend({
  stage: z
    .string()
    .trim()
    .max(80)
    .optional()
    .default(""),
  hiring: booleanParamSchema,
  recentFunding: booleanParamSchema,
});

export type FilterParams = z.infer<typeof filterQuerySchema>;

export const searchIndexQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
});

export const routeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9-]+$/i);

export const matchesRefreshSchema = z
  .object({
    force: z.boolean().optional(),
  })
  .strict()
  .optional()
  .default({});

export const previewFactInputSchema = z.object({
  kind: factKindSchema.optional(),
  label: factKindSchema.optional(),
  value: z.string().trim().max(200),
  source: factSourceSchema.optional(),
});

export const matchesPreviewSchema = z.object({
  facts: z.array(previewFactInputSchema).max(200).optional().default([]),
  targetSectors: z
    .array(z.string().trim().min(1).max(80))
    .max(30)
    .optional()
    .default([]),
  preferredStage: z.union([preferredStageSchema, z.literal("")]).optional(),
  workMode: z
    .string()
    .transform((val) => val.trim().slice(0, 80))
    .optional(),
});

export const draftToEmailSchema = z
  .union([
    z.literal(null),
    z.literal(""),
    z.string().trim().email("Please enter a valid recipient email.").max(200),
  ])
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

export const draftCreateSchema = z.object({
  personId: routeIdSchema,
  subject: z.string().trim().max(300).optional().default(""),
  body: z.string().max(10_000).optional().default(""),
  tone: draftToneSchema.optional(),
  generate: z.boolean().optional(),
  toEmail: draftToEmailSchema,
});

export const MAX_BATCH_DRAFTS = 10;

export const batchDraftCreateSchema = z.object({
  personIds: z
    .array(routeIdSchema)
    .min(1, "Select at least 1 founder.")
    .max(
      MAX_BATCH_DRAFTS,
      `You can batch draft up to ${MAX_BATCH_DRAFTS} founders at a time.`
    ),
  tone: draftToneSchema.optional(),
});

export const draftUpdateSchema = z
  .object({
    subject: z.string().trim().max(300).optional(),
    body: z.string().max(10_000).optional(),
    tone: draftToneSchema.optional(),
    toEmail: draftToEmailSchema,
  })
  .refine(
    (data) =>
      data.subject !== undefined ||
      data.body !== undefined ||
      data.tone !== undefined ||
      data.toEmail !== undefined,
    { message: "Provide subject, body, tone, or toEmail to update." }
  );

export const draftGenerateSchema = z.object({
  tone: draftToneSchema.optional().default("short"),
  seed: z.number().int().min(0).max(10_000).optional(),
  save: z.boolean().optional().default(true),
});

export const draftSendSchema = z
  .object({
    to: z.string().trim().max(200).optional(),
  })
  .strict();

export const gmailSendSchema = z.object({
  to: z.string().trim().max(200),
  confirm: z.unknown().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(1, "idempotencyKey is required.")
    .max(128, "idempotencyKey must be 128 characters or fewer.")
    .optional()
    .default(""),
});

export const dncCreateSchema = z.object({
  entry: z
    .string()
    .trim()
    .min(3, "Enter an email or @domain.")
    .max(200, "Entry must be 200 characters or fewer."),
  reason: z
    .string()
    .trim()
    .max(200, "Reason must be 200 characters or fewer.")
    .optional(),
});

export const agentModeSchema = z.enum(["ask", "auto"]);

export const settingsPatchSchema = z
  .object({
    openTracking: z.boolean().optional(),
    autoCalendar: z.boolean().optional(),
    agentMode: agentModeSchema.optional(),
  })
  .refine(
    (data) =>
      data.openTracking !== undefined ||
      data.autoCalendar !== undefined ||
      data.agentMode !== undefined,
    { message: "Provide openTracking, autoCalendar, or agentMode to update." }
  );

export const apiTokenScopeSchema = z.enum(["read", "draft", "send", "calendar"]);

export const apiTokenCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Token name is required.")
    .max(80, "Token name must be 80 characters or fewer."),
  scopes: z
    .array(apiTokenScopeSchema)
    .min(1, "Select at least one scope.")
    .max(4)
    .transform((items) => Array.from(new Set(items))),
  expiresInDays: z
    .union([z.literal(30), z.literal(90), z.null()])
    .optional()
    .default(90),
});

export const taskKindSchema = z.enum([
  "followup_day3",
  "followup_day7",
  "custom",
]);

export const taskStatusSchema = z.enum(["open", "done"]);

export const taskCreateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Task title is required.")
    .max(200, "Task title must be 200 characters or fewer."),
  notes: z
    .string()
    .trim()
    .max(1000, "Notes must be 1000 characters or fewer.")
    .optional()
    .default(""),
  dueAt: z.string().trim().min(1, "Due date is required.").max(64),
  kind: taskKindSchema.optional().default("custom"),
  draftId: routeIdSchema.nullable().optional(),
  personId: routeIdSchema.nullable().optional(),
});

export const taskPatchSchema = z
  .object({
    status: taskStatusSchema.optional(),
    dueAt: z.string().trim().min(1).max(64).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.dueAt !== undefined ||
      data.title !== undefined ||
      data.notes !== undefined,
    { message: "Provide status, dueAt, title, or notes to update." }
  );

export const draftSubjectsSchema = z
  .object({
    subject: z.string().trim().max(300).optional(),
    body: z.string().max(10_000).optional(),
  })
  .optional()
  .default({});

export const draftRewriteModeSchema = z.enum([
  "shorter",
  "warmer",
  "more specific",
]);

export const draftRewriteSchema = z.object({
  sentence: z
    .string()
    .trim()
    .min(1, "Select a sentence to rewrite.")
    .max(1000, "Sentence must be 1000 characters or fewer."),
  mode: draftRewriteModeSchema,
});

export const followUpCreateSchema = z
  .object({
    day: z.union([z.literal(3), z.literal(7)]).optional(),
  })
  .optional()
  .default({});

export const replySuggestSchema = z.object({
  replyText: z
    .string()
    .trim()
    .min(1, "Paste their reply first.")
    .max(4000, "Reply text must be 4000 characters or fewer."),
});

export const emailConfidenceQuerySchema = z.object({
  recheck: z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((val) => val === "true" || val === "1"),
});

export const trackNoteSchema = z
  .string()
  .trim()
  .max(280, "Note must be 280 characters or fewer.")
  .optional()
  .default("");

export const trackCardPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark_sent"),
    note: trackNoteSchema,
  }),
  z.object({
    action: z.literal("mark_replied"),
    note: trackNoteSchema,
  }),
  z.object({
    action: z.literal("back_to_drafted"),
    note: trackNoteSchema,
  }),
  z.object({
    action: z.literal("meeting_booked"),
    note: trackNoteSchema,
  }),
  z.object({
    action: z.literal("add_note"),
    note: z
      .string()
      .trim()
      .min(1, "Enter a short note.")
      .max(280, "Note must be 280 characters or fewer."),
  }),
]);

export function parseBrowseParams(
  raw: Record<string, string | string[] | undefined>
) {
  const first = (key: string) => {
    const val = raw[key];
    return Array.isArray(val) ? val[0] : val;
  };
  const parsed = browseQuerySchema.safeParse({
    q: first("q"),
    sector: first("sector"),
    city: first("city"),
  });
  if (!parsed.success) {
    return { q: "", sector: "", city: "" };
  }
  return parsed.data;
}

export function parseFilterParams(
  raw: Record<string, string | string[] | undefined>
): FilterParams {
  const first = (key: string) => {
    const val = raw[key];
    return Array.isArray(val) ? val[0] : val;
  };
  const parsed = filterQuerySchema.safeParse({
    q: first("q"),
    sector: first("sector"),
    city: first("city"),
    stage: first("stage"),
    hiring: first("hiring"),
    recentFunding: first("recentFunding"),
  });
  if (!parsed.success) {
    return {
      q: "",
      sector: "",
      city: "",
      stage: "",
      hiring: false,
      recentFunding: false,
    };
  }
  return parsed.data;
}
