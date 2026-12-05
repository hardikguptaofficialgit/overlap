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
  CompanySignals,
  DraftEngine,
  DraftSentence,
  DraftStatus,
  DraftTone,
  EducationEntry,
  EmailConfidence,
  ExperienceEntry,
  MatchReason,
  OutreachEventStatus,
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
    personId: text("person_id").references(() => people.id, {
      onDelete: "cascade",
    }),
    companyId: text("company_id").references(() => companies.id, {
      onDelete: "cascade",
    }),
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
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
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
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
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
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    status: text("status").$type<OutreachEventStatus>().notNull(),
    note: text("note").notNull().default(""),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (event) => [index("outreach_events_user_id_idx").on(event.userId)]
);
