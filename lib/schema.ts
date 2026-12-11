import type { AdapterAccountType } from "@auth/core/adapters";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  AgentMode,
  ApiTokenScope,
  CompanySignals,
  DoNotContactKind,
  DraftEngine,
  DraftSentence,
  DraftStatus,
  DraftTone,
  EducationEntry,
  EmailConfidence,
  ExperienceEntry,
  IntegrationProvider,
  IntegrationStatus,
  MatchReason,
  OutreachEventStatus,
  PendingSendStatus,
  ProfileAnswers,
  ProfilePreferences,
  Snippet,
  TaskKind,
  TaskStatus,
} from "./types";

/** Auth.js users table matching @auth/drizzle-adapter pg-core schema. */
export const users = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  image: text("image"),
});

/** Auth.js OAuth/credential account links matching @auth/drizzle-adapter. */
export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({
      columns: [account.provider, account.providerAccountId],
    }),
    index("account_user_id_idx").on(account.userId),
  ]
);

/** Auth.js database sessions table matching @auth/drizzle-adapter. */
export const sessions = pgTable(
  "session",
  {
    sessionToken: text("sessionToken").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (session) => [index("session_user_id_idx").on(session.userId)]
);

/** Auth.js verification tokens table matching @auth/drizzle-adapter. */
export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (verificationToken) => [
    primaryKey({
      columns: [verificationToken.identifier, verificationToken.token],
    }),
  ]
);

/** Startup companies table for future Neon/PostgreSQL persistence (global, read-only). */
export const companies = pgTable("companies", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  website: text("website").notNull(),
  city: text("city").notNull(),
  sector: text("sector").notNull(),
  stage: text("stage").notNull(),
  foundedYear: integer("founded_year").notNull(),
  oneLiner: text("one_liner").notNull(),
  whyWanted: text("why_wanted").notNull(),
  source: text("source").notNull(),
  signals: jsonb("signals").$type<CompanySignals>(),
});

/** Founders and early leaders linked to a company (global, read-only). */
export const people = pgTable("people", {
  id: text("id").primaryKey(),
  companyId: text("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  role: text("role").notNull(),
  location: text("location").notNull(),
  education: jsonb("education").$type<EducationEntry[]>().notNull().default([]),
  experience: jsonb("experience").$type<ExperienceEntry[]>().notNull().default([]),
  interests: jsonb("interests").$type<string[]>().notNull().default([]),
  publicLinks: jsonb("public_links").$type<string[]>().notNull().default([]),
  email: text("email"),
  emailConfidence: text("email_confidence")
    .$type<EmailConfidence>()
    .notNull()
    .default("unknown"),
  emailSource: text("email_source"),
  verified: boolean("verified").notNull().default(false),
});

/** Grounded public or candidate facts, scoped to the owning user. */
export const facts = pgTable(
  "facts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    personId: text("person_id"),
    companyId: text("company_id"),
    label: text("label").notNull(),
    value: text("value").notNull(),
    source: text("source").notNull(),
    verified: boolean("verified").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (fact) => [index("facts_user_id_idx").on(fact.userId)]
);

/** Candidate background profile used for matching, scoped to the owning user. */
export const profiles = pgTable(
  "profiles",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    headline: text("headline").notNull(),
    summary: text("summary").notNull(),
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    targetSectors: jsonb("target_sectors").$type<string[]>().notNull().default([]),
    targetCities: jsonb("target_cities").$type<string[]>().notNull().default([]),
    proofOfWork: text("proof_of_work").notNull(),
    cvFileName: text("cv_file_name"),
    cvText: text("cv_text"),
    answers: jsonb("answers").$type<
      ProfileAnswers & {
        preferences?: ProfilePreferences;
        snippets?: Snippet[];
      }
    >(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (profile) => [uniqueIndex("profiles_user_id_uidx").on(profile.userId)]
);

/** Overlap match records linking candidate profile to founders, scoped to user. */
export const matches = pgTable(
  "matches",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull(),
    companyId: text("company_id").notNull(),
    score: doublePrecision("score").notNull(),
    reasons: jsonb("reasons").$type<MatchReason[]>().notNull().default([]),
    sharedPoints: jsonb("shared_points").$type<string[]>().notNull().default([]),
    computedAt: timestamp("computed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (match) => [index("matches_user_id_idx").on(match.userId)]
);

/** Cold email drafts created for a specific founder, scoped to user. */
export const drafts = pgTable(
  "drafts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull(),
    companyId: text("company_id").notNull(),
    toEmail: text("to_email"),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status").$type<DraftStatus>().notNull().default("draft"),
    tone: text("tone").$type<DraftTone>(),
    engine: text("engine").$type<DraftEngine>(),
    seed: integer("seed"),
    generatedSubject: text("generated_subject"),
    generatedBody: text("generated_body"),
    generatedSentences: jsonb("generated_sentences").$type<DraftSentence[]>(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    providerMessageId: text("provider_message_id"),
    followUpOfDraftId: text("follow_up_of_draft_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (draft) => [index("drafts_user_id_idx").on(draft.userId)]
);

/** Outreach lifecycle events (drafted, scheduled, sent, replied, bounced, note, followup_drafted), scoped to user. */
export const outreachEvents = pgTable(
  "outreach_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    draftId: text("draft_id").references(() => drafts.id, {
      onDelete: "set null",
    }),
    personId: text("person_id").notNull(),
    companyId: text("company_id").notNull(),
    status: text("status").$type<OutreachEventStatus>().notNull(),
    note: text("note").notNull().default(""),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (event) => [index("outreach_events_user_id_idx").on(event.userId)]
);

/** Sliding-window rate limit buckets for multi-instance production persistence. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  timestamps: jsonb("timestamps").$type<number[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** External OAuth integrations (e.g., Google Gmail/Calendar) with encrypted tokens at rest. */
export const integrations = pgTable(
  "integrations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<IntegrationProvider>().notNull(),
    grantedScopes: jsonb("granted_scopes").$type<string[]>().notNull().default([]),
    accessTokenEncrypted: text("access_token_encrypted").notNull(),
    refreshTokenEncrypted: text("refresh_token_encrypted"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    googleEmail: text("google_email"),
    status: text("status").$type<IntegrationStatus>().notNull().default("connected"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (integration) => [
    uniqueIndex("integrations_user_provider_uidx").on(
      integration.userId,
      integration.provider
    ),
    index("integrations_user_id_idx").on(integration.userId),
  ]
);

/** Per-user preferences for outbound sending and tracking. */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  openTracking: boolean("open_tracking").notNull().default(false),
  autoCalendar: boolean("auto_calendar").notNull().default(false),
  agentMode: text("agent_mode").$type<AgentMode>().notNull().default("ask"),
  lastReplySyncAt: timestamp("last_reply_sync_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Per-user do-not-contact emails and @domains. */
export const doNotContact = pgTable(
  "do_not_contact",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    entry: text("entry").notNull(),
    kind: text("kind").$type<DoNotContactKind>().notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (row) => [
    uniqueIndex("do_not_contact_user_entry_uidx").on(row.userId, row.entry),
    index("do_not_contact_user_id_idx").on(row.userId),
  ]
);

/** Sent Gmail outreach records with idempotency keys, thread IDs, and open tracking tokens. */
export const sentEmails = pgTable(
  "sent_emails",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    draftId: text("draft_id")
      .notNull()
      .references(() => drafts.id, { onDelete: "cascade" }),
    gmailMessageId: text("gmail_message_id").notNull(),
    threadId: text("thread_id").notNull(),
    toEmail: text("to_email").notNull(),
    fromEmail: text("from_email").notNull(),
    subject: text("subject").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    openToken: text("open_token"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    replyFrom: text("reply_from"),
  },
  (row) => [
    index("sent_emails_user_id_idx").on(row.userId),
    index("sent_emails_draft_id_idx").on(row.draftId),
    uniqueIndex("sent_emails_user_idempotency_uidx").on(
      row.userId,
      row.idempotencyKey
    ),
    uniqueIndex("sent_emails_open_token_uidx").on(row.openToken),
  ]
);

/** Recorded open-tracking pixel hits for sent emails (opt-in only). */
export const emailOpens = pgTable(
  "email_opens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sentEmailId: text("sent_email_id")
      .notNull()
      .references(() => sentEmails.id, { onDelete: "cascade" }),
    draftId: text("draft_id").notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userAgent: text("user_agent"),
  },
  (row) => [
    index("email_opens_user_id_idx").on(row.userId),
    index("email_opens_sent_email_id_idx").on(row.sentEmailId),
  ]
);

/** Per-user follow-up and custom tasks, optionally synced to Google Calendar. */
export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    draftId: text("draft_id").references(() => drafts.id, {
      onDelete: "set null",
    }),
    personId: text("person_id"),
    title: text("title").notNull(),
    notes: text("notes").notNull().default(""),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    kind: text("kind").$type<TaskKind>().notNull(),
    status: text("status").$type<TaskStatus>().notNull().default("open"),
    calendarEventId: text("calendar_event_id"),
    calendarSyncedAt: timestamp("calendar_synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (task) => [
    index("tasks_user_id_idx").on(task.userId),
    index("tasks_draft_id_idx").on(task.draftId),
  ]
);

/** Per-user hashed bearer tokens for MCP AI client access. */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull(),
    scopes: jsonb("scopes").$type<ApiTokenScope[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (token) => [
    index("api_tokens_user_id_idx").on(token.userId),
    uniqueIndex("api_tokens_hash_uidx").on(token.hash),
  ]
);

/** Pending outbound email requests created by MCP agents in "ask" mode. */
export const pendingSends = pgTable(
  "pending_sends",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    draftId: text("draft_id")
      .notNull()
      .references(() => drafts.id, { onDelete: "cascade" }),
    to: text("to").notNull(),
    subject: text("subject").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    status: text("status")
      .$type<PendingSendStatus>()
      .notNull()
      .default("pending"),
    tokenId: text("token_id").notNull(),
    idempotencyKey: text("idempotency_key"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    errorMessage: text("error_message"),
    gmailMessageId: text("gmail_message_id"),
  },
  (row) => [
    index("pending_sends_user_id_idx").on(row.userId),
    index("pending_sends_draft_id_idx").on(row.draftId),
  ]
);
