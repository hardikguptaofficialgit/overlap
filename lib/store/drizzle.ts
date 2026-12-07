import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb, type OverlapDb } from "@/lib/db";
import * as schema from "@/lib/schema";
import type {
  Draft,
  Fact,
  Match,
  OutreachEvent,
  Profile,
  ProfileAnswers,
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
  if (!profile.answers && !profile.preferences) return null;
  const base: ProfileAnswers = profile.answers ?? {
    hometown: "",
    collegeCity: "",
    activities: "",
    interests: "",
    targetSectors: profile.targetSectors ?? [],
  };
  return profile.preferences
    ? { ...base, preferences: profile.preferences }
    : base;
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
    const { preferences, ...answersRest } = row.answers;
    profile.answers = answersRest;
    if (preferences) {
      profile.preferences = preferences;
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
}

/** Creates a Drizzle/PostgreSQL-backed OverlapStore. */
export function createDrizzleStore(connectionString?: string): OverlapStore {
  return new DrizzleOverlapStore(connectionString);
}
