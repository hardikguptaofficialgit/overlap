import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type {
  DraftStatus,
  EducationEntry,
  EmailConfidence,
  ExperienceEntry,
  OutreachEventStatus,
} from "./types";

/** Startup companies table for future Neon/PostgreSQL persistence. */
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
});

/** Founders and early leaders linked to a company. */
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

/** Grounded public facts about a person or company. */
export const facts = pgTable("facts", {
  id: text("id").primaryKey(),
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
});

/** Candidate background profile used for matching in later milestones. */
export const profiles = pgTable("profiles", {
  id: text("id").primaryKey(),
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
});

/** Overlap match records linking candidate profile to founders. */
export const matches = pgTable("matches", {
  id: text("id").primaryKey(),
  personId: text("person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" }),
  companyId: text("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  score: doublePrecision("score").notNull(),
  reasons: jsonb("reasons").$type<string[]>().notNull().default([]),
  sharedPoints: jsonb("shared_points").$type<string[]>().notNull().default([]),
  computedAt: timestamp("computed_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Cold email drafts created for a specific founder. */
export const drafts = pgTable("drafts", {
  id: text("id").primaryKey(),
  personId: text("person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" }),
  companyId: text("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  status: text("status").$type<DraftStatus>().notNull().default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Outreach lifecycle events (drafted, scheduled, sent, replied, bounced). */
export const outreachEvents = pgTable("outreach_events", {
  id: text("id").primaryKey(),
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
});
