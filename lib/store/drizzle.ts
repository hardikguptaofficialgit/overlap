import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { getDb, type OverlapDb } from "@/lib/db";
import * as schema from "@/lib/schema";
import type {
  ApiToken,
  DoNotContactEntry,
  Draft,
  EmailOpenRecord,
  Fact,
  IntegrationProvider,
  Match,
  OutreachEvent,
  PendingSend,
  Profile,
  ProfileAnswers,
  SentEmailRecord,
  Task,
  UserIntegration,
  UserSettings,
} from "@/lib/types";
import { ReadOnlyDatasetStore } from "./dataset";
import type { OverlapStore } from "./index";

function assertValidUserId(userId: string): string {
  const trimmed = userId.trim();
  if (!trimmed) {
    throw new Error("Invalid userId.");
  }
  return trimmed;
}

function toDateOrNow(iso: string | undefined | null): Date {
  if (!iso) return new Date();
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function serializeAnswersForDb(profile: Profile) {
  if (!profile.answers && !profile.preferences && !profile.snippets) {
    return null;
  }
  const base: ProfileAnswers = profile.answers ?? {
    hometown: "",
    collegeCity: "",
    activities: "",
    interests: "",
    targetSectors: profile.targetSectors ?? [],
  };
  return {
    ...base,
    ...(profile.preferences ? { preferences: profile.preferences } : {}),
    ...(profile.snippets !== undefined ? { snippets: profile.snippets } : {}),
  };
}

function mapProfileRow(row: typeof schema.profiles.$inferSelect): Profile {
  const profile: Profile = {
    id: row.id,
    userId: row.userId,
    name: row.name,
    email: row.email ?? null,
    headline: row.headline,
    summary: row.summary,
    skills: row.skills ?? [],
    targetSectors: row.targetSectors ?? [],
    targetCities: row.targetCities ?? [],
    proofOfWork: row.proofOfWork,
    cvFileName: row.cvFileName ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
  if (row.cvText !== null && row.cvText !== undefined) {
    profile.cvText = row.cvText;
  }
  if (row.answers !== null && row.answers !== undefined) {
    const { preferences, snippets, ...answersRest } = row.answers;
    profile.answers = answersRest;
    if (preferences) {
      profile.preferences = preferences;
    }
    if (Array.isArray(snippets)) {
      profile.snippets = snippets;
    }
  }
  return profile;
}

function mapFactRow(row: typeof schema.facts.$inferSelect): Fact {
  return {
    id: row.id,
    userId: row.userId,
    personId: row.personId ?? null,
    companyId: row.companyId ?? null,
    label: row.label,
    value: row.value,
    source: row.source,
    verified: row.verified,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapMatchRow(row: typeof schema.matches.$inferSelect): Match {
  return {
    id: row.id,
    userId: row.userId,
    personId: row.personId,
    companyId: row.companyId,
    score: row.score,
    reasons: row.reasons ?? [],
    sharedPoints: row.sharedPoints ?? [],
    computedAt: row.computedAt.toISOString(),
  };
}

function mapDraftRow(row: typeof schema.drafts.$inferSelect): Draft {
  const draft: Draft = {
    id: row.id,
    userId: row.userId,
    personId: row.personId,
    companyId: row.companyId,
    toEmail: row.toEmail ?? null,
    subject: row.subject,
    body: row.body,
    status: row.status,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    repliedAt: row.repliedAt ? row.repliedAt.toISOString() : null,
    providerMessageId: row.providerMessageId ?? null,
    followUpOfDraftId: row.followUpOfDraftId ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
  if (row.tone !== null && row.tone !== undefined) {
    draft.tone = row.tone;
  }
  if (row.engine !== null && row.engine !== undefined) {
    draft.engine = row.engine;
  }
  if (row.seed !== null && row.seed !== undefined) {
    draft.seed = row.seed;
  }
  if (row.generatedSubject !== null && row.generatedSubject !== undefined) {
    draft.generatedSubject = row.generatedSubject;
  }
  if (row.generatedBody !== null && row.generatedBody !== undefined) {
    draft.generatedBody = row.generatedBody;
  }
  if (row.generatedSentences !== null && row.generatedSentences !== undefined) {
    draft.generatedSentences = row.generatedSentences;
  }
  return draft;
}

function mapOutreachEventRow(
  row: typeof schema.outreachEvents.$inferSelect
): OutreachEvent {
  return {
    id: row.id,
    userId: row.userId,
    draftId: row.draftId ?? null,
    personId: row.personId,
    companyId: row.companyId,
    status: row.status,
    note: row.note,
    occurredAt: row.occurredAt.toISOString(),
  };
}

function mapIntegrationRow(
  row: typeof schema.integrations.$inferSelect
): UserIntegration {
  return {
    id: row.id,
    userId: row.userId,
    provider: row.provider,
    grantedScopes: row.grantedScopes ?? [],
    accessTokenEncrypted: row.accessTokenEncrypted,
    refreshTokenEncrypted: row.refreshTokenEncrypted ?? null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    googleEmail: row.googleEmail ?? null,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapUserSettingsRow(
  row: typeof schema.userSettings.$inferSelect
): UserSettings {
  return {
    userId: row.userId,
    openTracking: row.openTracking,
    autoCalendar: row.autoCalendar,
    agentMode: row.agentMode === "auto" ? "auto" : "ask",
    lastReplySyncAt: row.lastReplySyncAt
      ? row.lastReplySyncAt.toISOString()
      : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapApiTokenRow(
  row: typeof schema.apiTokens.$inferSelect
): ApiToken {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    prefix: row.prefix,
    hash: row.hash,
    scopes: row.scopes ?? [],
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  };
}

function mapPendingSendRow(
  row: typeof schema.pendingSends.$inferSelect
): PendingSend {
  return {
    id: row.id,
    userId: row.userId,
    draftId: row.draftId,
    to: row.to,
    subject: row.subject,
    createdAt: row.createdAt.toISOString(),
    status: row.status,
    tokenId: row.tokenId,
    idempotencyKey: row.idempotencyKey ?? null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    errorMessage: row.errorMessage ?? null,
    gmailMessageId: row.gmailMessageId ?? null,
  };
}

function mapTaskRow(row: typeof schema.tasks.$inferSelect): Task {
  return {
    id: row.id,
    userId: row.userId,
    draftId: row.draftId ?? null,
    personId: row.personId ?? null,
    title: row.title,
    notes: row.notes,
    dueAt: row.dueAt.toISOString(),
    kind: row.kind,
    status: row.status,
    calendarEventId: row.calendarEventId ?? null,
    calendarSyncedAt: row.calendarSyncedAt
      ? row.calendarSyncedAt.toISOString()
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapDoNotContactRow(
  row: typeof schema.doNotContact.$inferSelect
): DoNotContactEntry {
  return {
    id: row.id,
    userId: row.userId,
    entry: row.entry,
    kind: row.kind,
    reason: row.reason ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapSentEmailRow(
  row: typeof schema.sentEmails.$inferSelect
): SentEmailRecord {
  return {
    id: row.id,
    userId: row.userId,
    draftId: row.draftId,
    gmailMessageId: row.gmailMessageId,
    threadId: row.threadId,
    toEmail: row.toEmail,
    fromEmail: row.fromEmail,
    subject: row.subject,
    idempotencyKey: row.idempotencyKey,
    openToken: row.openToken ?? null,
    sentAt: row.sentAt.toISOString(),
    repliedAt: row.repliedAt ? row.repliedAt.toISOString() : null,
    replyFrom: row.replyFrom ?? null,
  };
}

function mapEmailOpenRow(
  row: typeof schema.emailOpens.$inferSelect
): EmailOpenRecord {
  return {
    id: row.id,
    userId: row.userId,
    sentEmailId: row.sentEmailId,
    draftId: row.draftId,
    openedAt: row.openedAt.toISOString(),
    userAgent: row.userAgent ?? null,
  };
}

/**
 * PostgreSQL/Drizzle-backed OverlapStore.
 * Connects lazily via the shared pg Pool when queries execute.
 * Startup companies and founders are served read-only from bundled JSON.
 */
export class DrizzleOverlapStore
  extends ReadOnlyDatasetStore
  implements OverlapStore
{
  private readonly connectionString?: string;

  constructor(connectionString?: string) {
    super();
    this.connectionString = connectionString?.trim() || undefined;
  }

  private get db(): OverlapDb {
    return getDb(this.connectionString);
  }

  async getProfile(userId: string): Promise<Profile | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.profiles)
      .where(eq(schema.profiles.userId, uid))
      .limit(1);
    return row ? mapProfileRow(row) : null;
  }

  async saveProfile(userId: string, profile: Profile): Promise<Profile> {
    const uid = assertValidUserId(userId);
    const updatedAt = toDateOrNow(profile.updatedAt);

    const [row] = await this.db
      .insert(schema.profiles)
      .values({
        id: profile.id,
        userId: uid,
        name: profile.name,
        email: profile.email ?? null,
        headline: profile.headline,
        summary: profile.summary,
        skills: profile.skills,
        targetSectors: profile.targetSectors,
        targetCities: profile.targetCities,
        proofOfWork: profile.proofOfWork,
        cvFileName: profile.cvFileName ?? null,
        cvText: profile.cvText ?? null,
        answers: serializeAnswersForDb(profile),
        updatedAt,
      })
      .onConflictDoUpdate({
        target: schema.profiles.userId,
        set: {
          name: profile.name,
          email: profile.email ?? null,
          headline: profile.headline,
          summary: profile.summary,
          skills: profile.skills,
          targetSectors: profile.targetSectors,
          targetCities: profile.targetCities,
          proofOfWork: profile.proofOfWork,
          cvFileName: profile.cvFileName ?? null,
          cvText: profile.cvText ?? null,
          answers: serializeAnswersForDb(profile),
          updatedAt,
        },
      })
      .returning();

    return mapProfileRow(row);
  }

  /**
   * Saves profile, replaces profile facts, and replaces matches in one
   * transaction with batched inserts and minimal Neon round trips.
   */
  async saveProfileWithFactsAndMatches(
    userId: string,
    input: { profile: Profile; facts: Fact[]; matches: Match[] }
  ): Promise<{ profile: Profile; facts: Fact[]; matches: Match[] }> {
    const uid = assertValidUserId(userId);
    const updatedAt = toDateOrNow(input.profile.updatedAt);

    const normalizedFacts: Fact[] = input.facts.map((fact) => ({
      ...fact,
      userId: uid,
      createdAt: toDateOrNow(fact.createdAt).toISOString(),
    }));
    const normalizedMatches: Match[] = input.matches.map((match) => ({
      ...match,
      userId: uid,
      computedAt: toDateOrNow(match.computedAt).toISOString(),
    }));

    const savedProfile = await this.db.transaction(async (tx) => {
      const [profileRows] = await Promise.all([
        tx
          .insert(schema.profiles)
          .values({
            id: input.profile.id,
            userId: uid,
            name: input.profile.name,
            email: input.profile.email ?? null,
            headline: input.profile.headline,
            summary: input.profile.summary,
            skills: input.profile.skills,
            targetSectors: input.profile.targetSectors,
            targetCities: input.profile.targetCities,
            proofOfWork: input.profile.proofOfWork,
            cvFileName: input.profile.cvFileName ?? null,
            cvText: input.profile.cvText ?? null,
            answers: serializeAnswersForDb(input.profile),
            updatedAt,
          })
          .onConflictDoUpdate({
            target: schema.profiles.userId,
            set: {
              name: input.profile.name,
              email: input.profile.email ?? null,
              headline: input.profile.headline,
              summary: input.profile.summary,
              skills: input.profile.skills,
              targetSectors: input.profile.targetSectors,
              targetCities: input.profile.targetCities,
              proofOfWork: input.profile.proofOfWork,
              cvFileName: input.profile.cvFileName ?? null,
              cvText: input.profile.cvText ?? null,
              answers: serializeAnswersForDb(input.profile),
              updatedAt,
            },
          })
          .returning(),
        tx
          .delete(schema.facts)
          .where(
            and(
              eq(schema.facts.userId, uid),
              isNull(schema.facts.personId),
              isNull(schema.facts.companyId)
            )
          ),
        tx.delete(schema.matches).where(eq(schema.matches.userId, uid)),
      ]);

      const insertOps: Array<Promise<unknown>> = [];
      if (normalizedFacts.length > 0) {
        insertOps.push(
          tx.insert(schema.facts).values(
            normalizedFacts.map((fact) => ({
              id: fact.id,
              userId: uid,
              personId: fact.personId ?? null,
              companyId: fact.companyId ?? null,
              label: fact.label,
              value: fact.value,
              source: fact.source,
              verified: fact.verified,
              createdAt: new Date(fact.createdAt),
            }))
          )
        );
      }
      if (normalizedMatches.length > 0) {
        insertOps.push(
          tx.insert(schema.matches).values(
            normalizedMatches.map((match) => ({
              id: match.id,
              userId: uid,
              personId: match.personId,
              companyId: match.companyId,
              score: match.score,
              reasons: match.reasons,
              sharedPoints: match.sharedPoints,
              computedAt: new Date(match.computedAt),
            }))
          )
        );
      }

      if (insertOps.length > 0) {
        await Promise.all(insertOps);
      }

      return mapProfileRow(profileRows[0]);
    });

    return {
      profile: savedProfile,
      facts: normalizedFacts,
      matches: normalizedMatches,
    };
  }

  async listFacts(userId: string, personId?: string): Promise<Fact[]> {
    const uid = assertValidUserId(userId);
    const condition = personId
      ? and(eq(schema.facts.userId, uid), eq(schema.facts.personId, personId))
      : eq(schema.facts.userId, uid);

    const rows = await this.db
      .select()
      .from(schema.facts)
      .where(condition)
      .orderBy(asc(schema.facts.createdAt), asc(schema.facts.id));

    return rows.map(mapFactRow);
  }

  async saveFact(userId: string, fact: Fact): Promise<Fact> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .insert(schema.facts)
      .values({
        id: fact.id,
        userId: uid,
        personId: fact.personId ?? null,
        companyId: fact.companyId ?? null,
        label: fact.label,
        value: fact.value,
        source: fact.source,
        verified: fact.verified,
        createdAt: toDateOrNow(fact.createdAt),
      })
      .onConflictDoUpdate({
        target: schema.facts.id,
        set: {
          personId: fact.personId ?? null,
          companyId: fact.companyId ?? null,
          label: fact.label,
          value: fact.value,
          source: fact.source,
          verified: fact.verified,
        },
        setWhere: eq(schema.facts.userId, uid),
      })
      .returning();

    if (rows.length === 0) {
      throw new Error("Fact belongs to another user.");
    }
    return mapFactRow(rows[0]);
  }

  async replaceProfileFacts(
    userId: string,
    profileFacts: Fact[]
  ): Promise<Fact[]> {
    const uid = assertValidUserId(userId);
    const normalized: Fact[] = profileFacts.map((fact) => ({
      ...fact,
      userId: uid,
      createdAt: toDateOrNow(fact.createdAt).toISOString(),
    }));

    await this.db.transaction(async (tx) => {
      await tx
        .delete(schema.facts)
        .where(
          and(
            eq(schema.facts.userId, uid),
            isNull(schema.facts.personId),
            isNull(schema.facts.companyId)
          )
        );

      if (normalized.length === 0) {
        return;
      }

      await tx.insert(schema.facts).values(
        normalized.map((fact) => ({
          id: fact.id,
          userId: uid,
          personId: fact.personId ?? null,
          companyId: fact.companyId ?? null,
          label: fact.label,
          value: fact.value,
          source: fact.source,
          verified: fact.verified,
          createdAt: new Date(fact.createdAt),
        }))
      );
    });

    return normalized;
  }

  async deleteFact(userId: string, id: string): Promise<boolean> {
    const uid = assertValidUserId(userId);
    const deleted = await this.db
      .delete(schema.facts)
      .where(and(eq(schema.facts.id, id), eq(schema.facts.userId, uid)))
      .returning({ id: schema.facts.id });
    return deleted.length > 0;
  }

  async listMatches(userId: string): Promise<Match[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.matches)
      .where(eq(schema.matches.userId, uid));
    return rows.map(mapMatchRow);
  }

  async saveMatches(userId: string, matches: Match[]): Promise<Match[]> {
    const uid = assertValidUserId(userId);
    const normalized: Match[] = matches.map((match) => ({
      ...match,
      userId: uid,
      computedAt: toDateOrNow(match.computedAt).toISOString(),
    }));

    await this.db.transaction(async (tx) => {
      await tx.delete(schema.matches).where(eq(schema.matches.userId, uid));

      if (normalized.length === 0) {
        return;
      }

      await tx.insert(schema.matches).values(
        normalized.map((match) => ({
          id: match.id,
          userId: uid,
          personId: match.personId,
          companyId: match.companyId,
          score: match.score,
          reasons: match.reasons,
          sharedPoints: match.sharedPoints,
          computedAt: new Date(match.computedAt),
        }))
      );
    });

    return normalized;
  }

  async listDrafts(userId: string): Promise<Draft[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.drafts)
      .where(eq(schema.drafts.userId, uid))
      .orderBy(asc(schema.drafts.createdAt), asc(schema.drafts.id));
    return rows.map(mapDraftRow);
  }

  async getDraft(userId: string, id: string): Promise<Draft | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.drafts)
      .where(and(eq(schema.drafts.id, id), eq(schema.drafts.userId, uid)))
      .limit(1);
    return row ? mapDraftRow(row) : null;
  }

  async saveDraft(userId: string, draft: Draft): Promise<Draft> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .insert(schema.drafts)
      .values({
        id: draft.id,
        userId: uid,
        personId: draft.personId,
        companyId: draft.companyId,
        toEmail: draft.toEmail ?? null,
        subject: draft.subject,
        body: draft.body,
        status: draft.status,
        tone: draft.tone ?? null,
        engine: draft.engine ?? null,
        seed: draft.seed ?? null,
        generatedSubject: draft.generatedSubject ?? null,
        generatedBody: draft.generatedBody ?? null,
        generatedSentences: draft.generatedSentences ?? null,
        sentAt: draft.sentAt ? toDateOrNow(draft.sentAt) : null,
        repliedAt: draft.repliedAt ? toDateOrNow(draft.repliedAt) : null,
        providerMessageId: draft.providerMessageId ?? null,
        followUpOfDraftId: draft.followUpOfDraftId ?? null,
        createdAt: toDateOrNow(draft.createdAt),
        updatedAt: toDateOrNow(draft.updatedAt),
      })
      .onConflictDoUpdate({
        target: schema.drafts.id,
        set: {
          personId: draft.personId,
          companyId: draft.companyId,
          toEmail: draft.toEmail ?? null,
          subject: draft.subject,
          body: draft.body,
          status: draft.status,
          tone: draft.tone ?? null,
          engine: draft.engine ?? null,
          seed: draft.seed ?? null,
          generatedSubject: draft.generatedSubject ?? null,
          generatedBody: draft.generatedBody ?? null,
          generatedSentences: draft.generatedSentences ?? null,
          sentAt: draft.sentAt ? toDateOrNow(draft.sentAt) : null,
          repliedAt: draft.repliedAt ? toDateOrNow(draft.repliedAt) : null,
          providerMessageId: draft.providerMessageId ?? null,
          followUpOfDraftId: draft.followUpOfDraftId ?? null,
          updatedAt: toDateOrNow(draft.updatedAt),
        },
        setWhere: eq(schema.drafts.userId, uid),
      })
      .returning();

    if (rows.length === 0) {
      throw new Error("Draft belongs to another user.");
    }
    return mapDraftRow(rows[0]);
  }

  async listOutreachEvents(userId: string): Promise<OutreachEvent[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.outreachEvents)
      .where(eq(schema.outreachEvents.userId, uid))
      .orderBy(
        asc(schema.outreachEvents.occurredAt),
        asc(schema.outreachEvents.id)
      );
    return rows.map(mapOutreachEventRow);
  }

  async saveOutreachEvent(
    userId: string,
    event: OutreachEvent
  ): Promise<OutreachEvent> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .insert(schema.outreachEvents)
      .values({
        id: event.id,
        userId: uid,
        draftId: event.draftId ?? null,
        personId: event.personId,
        companyId: event.companyId,
        status: event.status,
        note: event.note,
        occurredAt: toDateOrNow(event.occurredAt),
      })
      .onConflictDoUpdate({
        target: schema.outreachEvents.id,
        set: {
          draftId: event.draftId ?? null,
          personId: event.personId,
          companyId: event.companyId,
          status: event.status,
          note: event.note,
          occurredAt: toDateOrNow(event.occurredAt),
        },
        setWhere: eq(schema.outreachEvents.userId, uid),
      })
      .returning();

    if (rows.length === 0) {
      throw new Error("Outreach event belongs to another user.");
    }
    return mapOutreachEventRow(rows[0]);
  }

  async getIntegration(
    userId: string,
    provider: IntegrationProvider
  ): Promise<UserIntegration | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.integrations)
      .where(
        and(
          eq(schema.integrations.userId, uid),
          eq(schema.integrations.provider, provider)
        )
      )
      .limit(1);
    return row ? mapIntegrationRow(row) : null;
  }

  async saveIntegration(
    userId: string,
    integration: UserIntegration
  ): Promise<UserIntegration> {
    const uid = assertValidUserId(userId);
    const now = new Date();
    const [row] = await this.db
      .insert(schema.integrations)
      .values({
        id: integration.id,
        userId: uid,
        provider: integration.provider,
        grantedScopes: integration.grantedScopes,
        accessTokenEncrypted: integration.accessTokenEncrypted,
        refreshTokenEncrypted: integration.refreshTokenEncrypted ?? null,
        expiresAt: integration.expiresAt
          ? toDateOrNow(integration.expiresAt)
          : null,
        googleEmail: integration.googleEmail ?? null,
        status: integration.status,
        createdAt: toDateOrNow(integration.createdAt),
        updatedAt: integration.updatedAt ? toDateOrNow(integration.updatedAt) : now,
      })
      .onConflictDoUpdate({
        target: [schema.integrations.userId, schema.integrations.provider],
        set: {
          grantedScopes: integration.grantedScopes,
          accessTokenEncrypted: integration.accessTokenEncrypted,
          refreshTokenEncrypted: integration.refreshTokenEncrypted ?? null,
          expiresAt: integration.expiresAt
            ? toDateOrNow(integration.expiresAt)
            : null,
          googleEmail: integration.googleEmail ?? null,
          status: integration.status,
          updatedAt: integration.updatedAt ? toDateOrNow(integration.updatedAt) : now,
        },
      })
      .returning();
    return mapIntegrationRow(row);
  }

  async deleteIntegration(
    userId: string,
    provider: IntegrationProvider
  ): Promise<boolean> {
    const uid = assertValidUserId(userId);
    const deleted = await this.db
      .delete(schema.integrations)
      .where(
        and(
          eq(schema.integrations.userId, uid),
          eq(schema.integrations.provider, provider)
        )
      )
      .returning({ id: schema.integrations.id });
    return deleted.length > 0;
  }

  async getUserSettings(userId: string): Promise<UserSettings> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.userSettings)
      .where(eq(schema.userSettings.userId, uid))
      .limit(1);
    if (!row) {
      return {
        userId: uid,
        openTracking: false,
        autoCalendar: false,
        agentMode: "ask",
        lastReplySyncAt: null,
        updatedAt: new Date(0).toISOString(),
      };
    }
    return mapUserSettingsRow(row);
  }

  async saveUserSettings(
    userId: string,
    patch: Partial<
      Pick<
        UserSettings,
        "openTracking" | "autoCalendar" | "agentMode" | "lastReplySyncAt"
      >
    >
  ): Promise<UserSettings> {
    const uid = assertValidUserId(userId);
    const current = await this.getUserSettings(uid);
    const openTracking =
      patch.openTracking !== undefined
        ? patch.openTracking
        : current.openTracking;
    const autoCalendar =
      patch.autoCalendar !== undefined
        ? patch.autoCalendar
        : current.autoCalendar;
    const agentMode =
      patch.agentMode !== undefined ? patch.agentMode : current.agentMode;
    const lastReplySyncAt =
      patch.lastReplySyncAt !== undefined
        ? patch.lastReplySyncAt
        : current.lastReplySyncAt;
    const now = new Date();
    const [row] = await this.db
      .insert(schema.userSettings)
      .values({
        userId: uid,
        openTracking,
        autoCalendar,
        agentMode,
        lastReplySyncAt: lastReplySyncAt ? toDateOrNow(lastReplySyncAt) : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.userSettings.userId,
        set: {
          openTracking,
          autoCalendar,
          agentMode,
          lastReplySyncAt: lastReplySyncAt
            ? toDateOrNow(lastReplySyncAt)
            : null,
          updatedAt: now,
        },
      })
      .returning();
    return mapUserSettingsRow(row);
  }

  async listApiTokens(userId: string): Promise<ApiToken[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.apiTokens)
      .where(eq(schema.apiTokens.userId, uid))
      .orderBy(desc(schema.apiTokens.createdAt));
    return rows.map(mapApiTokenRow);
  }

  async getApiToken(userId: string, id: string): Promise<ApiToken | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.apiTokens)
      .where(and(eq(schema.apiTokens.id, id), eq(schema.apiTokens.userId, uid)))
      .limit(1);
    return row ? mapApiTokenRow(row) : null;
  }

  async getApiTokenByHash(hash: string): Promise<ApiToken | null> {
    const trimmed = hash.trim().toLowerCase();
    if (!trimmed) return null;
    const [row] = await this.db
      .select()
      .from(schema.apiTokens)
      .where(eq(schema.apiTokens.hash, trimmed))
      .limit(1);
    return row ? mapApiTokenRow(row) : null;
  }

  async saveApiToken(userId: string, token: ApiToken): Promise<ApiToken> {
    const uid = assertValidUserId(userId);
    const normalizedHash = token.hash.trim().toLowerCase();
    const rows = await this.db
      .insert(schema.apiTokens)
      .values({
        id: token.id,
        userId: uid,
        name: token.name,
        prefix: token.prefix,
        hash: normalizedHash,
        scopes: token.scopes,
        createdAt: toDateOrNow(token.createdAt),
        lastUsedAt: token.lastUsedAt ? toDateOrNow(token.lastUsedAt) : null,
        expiresAt: token.expiresAt ? toDateOrNow(token.expiresAt) : null,
        revokedAt: token.revokedAt ? toDateOrNow(token.revokedAt) : null,
      })
      .onConflictDoUpdate({
        target: schema.apiTokens.id,
        set: {
          name: token.name,
          scopes: token.scopes,
          lastUsedAt: token.lastUsedAt ? toDateOrNow(token.lastUsedAt) : null,
          expiresAt: token.expiresAt ? toDateOrNow(token.expiresAt) : null,
          revokedAt: token.revokedAt ? toDateOrNow(token.revokedAt) : null,
        },
        setWhere: eq(schema.apiTokens.userId, uid),
      })
      .returning();

    if (rows.length === 0) {
      throw new Error("API token belongs to another user.");
    }
    return mapApiTokenRow(rows[0]);
  }

  async listPendingSends(userId: string): Promise<PendingSend[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.pendingSends)
      .where(eq(schema.pendingSends.userId, uid))
      .orderBy(desc(schema.pendingSends.createdAt));
    return rows.map(mapPendingSendRow);
  }

  async getPendingSend(
    userId: string,
    id: string
  ): Promise<PendingSend | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.pendingSends)
      .where(
        and(eq(schema.pendingSends.id, id), eq(schema.pendingSends.userId, uid))
      )
      .limit(1);
    return row ? mapPendingSendRow(row) : null;
  }

  async savePendingSend(
    userId: string,
    pendingSend: PendingSend
  ): Promise<PendingSend> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .insert(schema.pendingSends)
      .values({
        id: pendingSend.id,
        userId: uid,
        draftId: pendingSend.draftId,
        to: pendingSend.to,
        subject: pendingSend.subject,
        createdAt: toDateOrNow(pendingSend.createdAt),
        status: pendingSend.status,
        tokenId: pendingSend.tokenId,
        idempotencyKey: pendingSend.idempotencyKey ?? null,
        resolvedAt: pendingSend.resolvedAt
          ? toDateOrNow(pendingSend.resolvedAt)
          : null,
        errorMessage: pendingSend.errorMessage ?? null,
        gmailMessageId: pendingSend.gmailMessageId ?? null,
      })
      .onConflictDoUpdate({
        target: schema.pendingSends.id,
        set: {
          status: pendingSend.status,
          resolvedAt: pendingSend.resolvedAt
            ? toDateOrNow(pendingSend.resolvedAt)
            : null,
          errorMessage: pendingSend.errorMessage ?? null,
          gmailMessageId: pendingSend.gmailMessageId ?? null,
        },
        setWhere: eq(schema.pendingSends.userId, uid),
      })
      .returning();

    if (rows.length === 0) {
      throw new Error("Pending send belongs to another user.");
    }
    return mapPendingSendRow(rows[0]);
  }

  async listTasks(userId: string): Promise<Task[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.tasks)
      .where(eq(schema.tasks.userId, uid))
      .orderBy(asc(schema.tasks.dueAt), asc(schema.tasks.createdAt));
    return rows.map(mapTaskRow);
  }

  async getTask(userId: string, id: string): Promise<Task | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.tasks)
      .where(and(eq(schema.tasks.id, id), eq(schema.tasks.userId, uid)))
      .limit(1);
    return row ? mapTaskRow(row) : null;
  }

  async saveTask(userId: string, task: Task): Promise<Task> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .insert(schema.tasks)
      .values({
        id: task.id,
        userId: uid,
        draftId: task.draftId ?? null,
        personId: task.personId ?? null,
        title: task.title,
        notes: task.notes ?? "",
        dueAt: toDateOrNow(task.dueAt),
        kind: task.kind,
        status: task.status,
        calendarEventId: task.calendarEventId ?? null,
        calendarSyncedAt: task.calendarSyncedAt
          ? toDateOrNow(task.calendarSyncedAt)
          : null,
        createdAt: toDateOrNow(task.createdAt),
      })
      .onConflictDoUpdate({
        target: schema.tasks.id,
        set: {
          draftId: task.draftId ?? null,
          personId: task.personId ?? null,
          title: task.title,
          notes: task.notes ?? "",
          dueAt: toDateOrNow(task.dueAt),
          kind: task.kind,
          status: task.status,
          calendarEventId: task.calendarEventId ?? null,
          calendarSyncedAt: task.calendarSyncedAt
            ? toDateOrNow(task.calendarSyncedAt)
            : null,
        },
        setWhere: eq(schema.tasks.userId, uid),
      })
      .returning();

    if (rows.length === 0) {
      throw new Error("Task belongs to another user.");
    }
    return mapTaskRow(rows[0]);
  }

  async deleteTask(userId: string, id: string): Promise<boolean> {
    const uid = assertValidUserId(userId);
    const deleted = await this.db
      .delete(schema.tasks)
      .where(and(eq(schema.tasks.id, id), eq(schema.tasks.userId, uid)))
      .returning({ id: schema.tasks.id });
    return deleted.length > 0;
  }

  async listDoNotContact(userId: string): Promise<DoNotContactEntry[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.doNotContact)
      .where(eq(schema.doNotContact.userId, uid))
      .orderBy(desc(schema.doNotContact.createdAt));
    return rows.map(mapDoNotContactRow);
  }

  async saveDoNotContact(
    userId: string,
    entry: DoNotContactEntry
  ): Promise<DoNotContactEntry> {
    const uid = assertValidUserId(userId);
    const normalized = entry.entry.trim().toLowerCase();
    const [row] = await this.db
      .insert(schema.doNotContact)
      .values({
        id: entry.id,
        userId: uid,
        entry: normalized,
        kind: entry.kind,
        reason: entry.reason ?? null,
        createdAt: toDateOrNow(entry.createdAt),
      })
      .onConflictDoUpdate({
        target: [schema.doNotContact.userId, schema.doNotContact.entry],
        set: {
          kind: entry.kind,
          reason: entry.reason ?? null,
        },
      })
      .returning();
    return mapDoNotContactRow(row);
  }

  async deleteDoNotContact(userId: string, id: string): Promise<boolean> {
    const uid = assertValidUserId(userId);
    const deleted = await this.db
      .delete(schema.doNotContact)
      .where(
        and(eq(schema.doNotContact.id, id), eq(schema.doNotContact.userId, uid))
      )
      .returning({ id: schema.doNotContact.id });
    return deleted.length > 0;
  }

  async listSentEmails(userId: string): Promise<SentEmailRecord[]> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .select()
      .from(schema.sentEmails)
      .where(eq(schema.sentEmails.userId, uid))
      .orderBy(asc(schema.sentEmails.sentAt), asc(schema.sentEmails.id));
    return rows.map(mapSentEmailRow);
  }

  async getSentEmailByDraftId(
    userId: string,
    draftId: string
  ): Promise<SentEmailRecord | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.sentEmails)
      .where(
        and(
          eq(schema.sentEmails.userId, uid),
          eq(schema.sentEmails.draftId, draftId)
        )
      )
      .limit(1);
    return row ? mapSentEmailRow(row) : null;
  }

  async getSentEmailByIdempotencyKey(
    userId: string,
    idempotencyKey: string
  ): Promise<SentEmailRecord | null> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .select()
      .from(schema.sentEmails)
      .where(
        and(
          eq(schema.sentEmails.userId, uid),
          eq(schema.sentEmails.idempotencyKey, idempotencyKey)
        )
      )
      .limit(1);
    return row ? mapSentEmailRow(row) : null;
  }

  async getSentEmailByOpenToken(
    token: string
  ): Promise<SentEmailRecord | null> {
    const trimmed = token.trim();
    if (!trimmed) return null;
    const [row] = await this.db
      .select()
      .from(schema.sentEmails)
      .where(eq(schema.sentEmails.openToken, trimmed))
      .limit(1);
    return row ? mapSentEmailRow(row) : null;
  }

  async saveSentEmail(
    userId: string,
    record: SentEmailRecord
  ): Promise<SentEmailRecord> {
    const uid = assertValidUserId(userId);
    const rows = await this.db
      .insert(schema.sentEmails)
      .values({
        id: record.id,
        userId: uid,
        draftId: record.draftId,
        gmailMessageId: record.gmailMessageId,
        threadId: record.threadId,
        toEmail: record.toEmail,
        fromEmail: record.fromEmail,
        subject: record.subject,
        idempotencyKey: record.idempotencyKey,
        openToken: record.openToken ?? null,
        sentAt: toDateOrNow(record.sentAt),
        repliedAt: record.repliedAt ? toDateOrNow(record.repliedAt) : null,
        replyFrom: record.replyFrom ?? null,
      })
      .onConflictDoUpdate({
        target: schema.sentEmails.id,
        set: {
          gmailMessageId: record.gmailMessageId,
          threadId: record.threadId,
          toEmail: record.toEmail,
          fromEmail: record.fromEmail,
          subject: record.subject,
          openToken: record.openToken ?? null,
          sentAt: toDateOrNow(record.sentAt),
          repliedAt: record.repliedAt ? toDateOrNow(record.repliedAt) : null,
          replyFrom: record.replyFrom ?? null,
        },
        setWhere: eq(schema.sentEmails.userId, uid),
      })
      .returning();

    if (rows.length === 0) {
      throw new Error("Sent email record belongs to another user.");
    }
    return mapSentEmailRow(rows[0]);
  }

  async listEmailOpens(
    userId: string,
    sentEmailId?: string
  ): Promise<EmailOpenRecord[]> {
    const uid = assertValidUserId(userId);
    const condition = sentEmailId
      ? and(
          eq(schema.emailOpens.userId, uid),
          eq(schema.emailOpens.sentEmailId, sentEmailId)
        )
      : eq(schema.emailOpens.userId, uid);
    const rows = await this.db
      .select()
      .from(schema.emailOpens)
      .where(condition)
      .orderBy(asc(schema.emailOpens.openedAt), asc(schema.emailOpens.id));
    return rows.map(mapEmailOpenRow);
  }

  async saveEmailOpen(
    userId: string,
    open: EmailOpenRecord
  ): Promise<EmailOpenRecord> {
    const uid = assertValidUserId(userId);
    const [row] = await this.db
      .insert(schema.emailOpens)
      .values({
        id: open.id,
        userId: uid,
        sentEmailId: open.sentEmailId,
        draftId: open.draftId,
        openedAt: toDateOrNow(open.openedAt),
        userAgent: open.userAgent ?? null,
      })
      .returning();
    return mapEmailOpenRow(row);
  }
}

/** Creates a Drizzle/PostgreSQL-backed OverlapStore. */
export function createDrizzleStore(connectionString?: string): OverlapStore {
  return new DrizzleOverlapStore(connectionString);
}
