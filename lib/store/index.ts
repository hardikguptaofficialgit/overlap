import path from "node:path";
import { getDatabaseUrl } from "@/lib/db";
import type {
  ApiToken,
  Company,
  DoNotContactEntry,
  Draft,
  EmailOpenRecord,
  Fact,
  IntegrationProvider,
  Match,
  OutreachEvent,
  PendingSend,
  Person,
  Profile,
  SentEmailRecord,
  StartupDatasetMeta,
  Task,
  UserIntegration,
  UserSettings,
} from "@/lib/types";
import {
  ReadOnlyDatasetStore,
  type CompanyFilter,
  type PeopleFilter,
  type PersonWithCompany,
} from "./dataset";
import { createDrizzleStore } from "./drizzle";
import {
  atomicWriteJson,
  readJsonOrDefault,
  safePathSegment,
} from "./json-file";

export type { CompanyFilter, PeopleFilter, PersonWithCompany };

/** Persistence contract for Overlap. Swap implementations in createStore(). */
export interface OverlapStore {
  getDatasetMeta(): Promise<StartupDatasetMeta>;
  listCompanies(filter?: CompanyFilter): Promise<Company[]>;
  getCompany(id: string): Promise<Company | null>;
  getCompanyWithFounders(
    id: string
  ): Promise<{ company: Company; founders: Person[] } | null>;
  listPeople(filter?: PeopleFilter): Promise<PersonWithCompany[]>;
  getPerson(id: string): Promise<PersonWithCompany | null>;
  searchPeople(query: string): Promise<PersonWithCompany[]>;
  listSectors(): Promise<string[]>;
  listCities(): Promise<string[]>;
  listStages(): Promise<string[]>;
  getProfile(userId: string): Promise<Profile | null>;
  saveProfile(userId: string, profile: Profile): Promise<Profile>;
  saveProfileWithFactsAndMatches(
    userId: string,
    input: { profile: Profile; facts: Fact[]; matches: Match[] }
  ): Promise<{ profile: Profile; facts: Fact[]; matches: Match[] }>;
  listFacts(userId: string, personId?: string): Promise<Fact[]>;
  saveFact(userId: string, fact: Fact): Promise<Fact>;
  replaceProfileFacts(userId: string, facts: Fact[]): Promise<Fact[]>;
  deleteFact(userId: string, id: string): Promise<boolean>;
  listMatches(userId: string): Promise<Match[]>;
  saveMatches(userId: string, matches: Match[]): Promise<Match[]>;
  listDrafts(userId: string): Promise<Draft[]>;
  getDraft(userId: string, id: string): Promise<Draft | null>;
  saveDraft(userId: string, draft: Draft): Promise<Draft>;
  listOutreachEvents(userId: string): Promise<OutreachEvent[]>;
  saveOutreachEvent(
    userId: string,
    event: OutreachEvent
  ): Promise<OutreachEvent>;
  getIntegration(
    userId: string,
    provider: IntegrationProvider
  ): Promise<UserIntegration | null>;
  saveIntegration(
    userId: string,
    integration: UserIntegration
  ): Promise<UserIntegration>;
  deleteIntegration(
    userId: string,
    provider: IntegrationProvider
  ): Promise<boolean>;
  getUserSettings(userId: string): Promise<UserSettings>;
  saveUserSettings(
    userId: string,
    patch: Partial<
      Pick<
        UserSettings,
        "openTracking" | "autoCalendar" | "agentMode" | "lastReplySyncAt"
      >
    >
  ): Promise<UserSettings>;
  listApiTokens(userId: string): Promise<ApiToken[]>;
  getApiToken(userId: string, id: string): Promise<ApiToken | null>;
  getApiTokenByHash(hash: string): Promise<ApiToken | null>;
  saveApiToken(userId: string, token: ApiToken): Promise<ApiToken>;
  listPendingSends(userId: string): Promise<PendingSend[]>;
  getPendingSend(userId: string, id: string): Promise<PendingSend | null>;
  savePendingSend(userId: string, pendingSend: PendingSend): Promise<PendingSend>;
  listTasks(userId: string): Promise<Task[]>;
  getTask(userId: string, id: string): Promise<Task | null>;
  saveTask(userId: string, task: Task): Promise<Task>;
  deleteTask(userId: string, id: string): Promise<boolean>;
  listDoNotContact(userId: string): Promise<DoNotContactEntry[]>;
  saveDoNotContact(
    userId: string,
    entry: DoNotContactEntry
  ): Promise<DoNotContactEntry>;
  deleteDoNotContact(userId: string, id: string): Promise<boolean>;
  listSentEmails(userId: string): Promise<SentEmailRecord[]>;
  getSentEmailByDraftId(
    userId: string,
    draftId: string
  ): Promise<SentEmailRecord | null>;
  getSentEmailByIdempotencyKey(
    userId: string,
    idempotencyKey: string
  ): Promise<SentEmailRecord | null>;
  getSentEmailByOpenToken(token: string): Promise<SentEmailRecord | null>;
  saveSentEmail(
    userId: string,
    record: SentEmailRecord
  ): Promise<SentEmailRecord>;
  listEmailOpens(
    userId: string,
    sentEmailId?: string
  ): Promise<EmailOpenRecord[]>;
  saveEmailOpen(
    userId: string,
    open: EmailOpenRecord
  ): Promise<EmailOpenRecord>;
}

export const DEFAULT_RUNTIME_DATA_DIR = path.join(process.cwd(), ".data");

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) return [...items, item];
  const next = [...items];
  next[index] = item;
  return next;
}

class FileOverlapStore extends ReadOnlyDatasetStore implements OverlapStore {
  private readonly runtimeDataDir: string;

  constructor(runtimeDataDir = DEFAULT_RUNTIME_DATA_DIR) {
    super();
    this.runtimeDataDir = runtimeDataDir;
  }

  private userFilePath(userId: string, name: string): string {
    const safeUser = safePathSegment(userId, "userId");
    const usersRoot = path.resolve(this.runtimeDataDir, "users");
    const resolved = path.resolve(usersRoot, safeUser, name);
    if (!resolved.startsWith(`${usersRoot}${path.sep}`)) {
      throw new Error("Invalid user storage path.");
    }
    return resolved;
  }

  async getProfile(userId: string): Promise<Profile | null> {
    const profile = await readJsonOrDefault<Profile | null>(
      this.userFilePath(userId, "profile.json"),
      null
    );
    if (!profile || profile.userId !== userId) {
      return null;
    }
    return profile;
  }

  async saveProfile(userId: string, profile: Profile): Promise<Profile> {
    const scoped: Profile = { ...profile, userId };
    await atomicWriteJson(this.userFilePath(userId, "profile.json"), scoped);
    return scoped;
  }

  async saveProfileWithFactsAndMatches(
    userId: string,
    input: { profile: Profile; facts: Fact[]; matches: Match[] }
  ): Promise<{ profile: Profile; facts: Fact[]; matches: Match[] }> {
    const [profile, facts, matches] = await Promise.all([
      this.saveProfile(userId, input.profile),
      this.replaceProfileFacts(userId, input.facts),
      this.saveMatches(userId, input.matches),
    ]);
    return { profile, facts, matches };
  }

  async listFacts(userId: string, personId?: string): Promise<Fact[]> {
    const facts = await readJsonOrDefault<Fact[]>(
      this.userFilePath(userId, "facts.json"),
      []
    );
    const owned = facts.filter((fact) => fact.userId === userId);
    if (!personId) return owned;
    return owned.filter((fact) => fact.personId === personId);
  }

  async saveFact(userId: string, fact: Fact): Promise<Fact> {
    const scoped: Fact = { ...fact, userId };
    const facts = await this.listFacts(userId);
    const next = upsertById(facts, scoped);
    await atomicWriteJson(this.userFilePath(userId, "facts.json"), next);
    return scoped;
  }

  async replaceProfileFacts(
    userId: string,
    profileFacts: Fact[]
  ): Promise<Fact[]> {
    const existing = await this.listFacts(userId);
    const otherFacts = existing.filter(
      (fact) => fact.personId !== null || fact.companyId !== null
    );
    const scopedProfileFacts = profileFacts.map((fact) => ({
      ...fact,
      userId,
    }));
    const next = [...otherFacts, ...scopedProfileFacts];
    await atomicWriteJson(this.userFilePath(userId, "facts.json"), next);
    return scopedProfileFacts;
  }

  async deleteFact(userId: string, id: string): Promise<boolean> {
    const existing = await this.listFacts(userId);
    const next = existing.filter((fact) => fact.id !== id);
    if (next.length === existing.length) return false;
    await atomicWriteJson(this.userFilePath(userId, "facts.json"), next);
    return true;
  }

  async listMatches(userId: string): Promise<Match[]> {
    const items = await readJsonOrDefault<Match[]>(
      this.userFilePath(userId, "matches.json"),
      []
    );
    return items.filter((item) => item.userId === userId);
  }

  async saveMatches(userId: string, matches: Match[]): Promise<Match[]> {
    const scoped = matches.map((match) => ({ ...match, userId }));
    await atomicWriteJson(this.userFilePath(userId, "matches.json"), scoped);
    return scoped;
  }

  async listDrafts(userId: string): Promise<Draft[]> {
    const items = await readJsonOrDefault<Draft[]>(
      this.userFilePath(userId, "drafts.json"),
      []
    );
    return items.filter((item) => item.userId === userId);
  }

  async getDraft(userId: string, id: string): Promise<Draft | null> {
    const drafts = await this.listDrafts(userId);
    return drafts.find((draft) => draft.id === id) ?? null;
  }

  async saveDraft(userId: string, draft: Draft): Promise<Draft> {
    const scoped: Draft = { ...draft, userId };
    const drafts = await this.listDrafts(userId);
    const next = upsertById(drafts, scoped);
    await atomicWriteJson(this.userFilePath(userId, "drafts.json"), next);
    return scoped;
  }

  async listOutreachEvents(userId: string): Promise<OutreachEvent[]> {
    const items = await readJsonOrDefault<OutreachEvent[]>(
      this.userFilePath(userId, "outreach-events.json"),
      []
    );
    return items.filter((item) => item.userId === userId);
  }

  async saveOutreachEvent(
    userId: string,
    event: OutreachEvent
  ): Promise<OutreachEvent> {
    const scoped: OutreachEvent = { ...event, userId };
    const events = await this.listOutreachEvents(userId);
    const next = upsertById(events, scoped);
    await atomicWriteJson(
      this.userFilePath(userId, "outreach-events.json"),
      next
    );
    return scoped;
  }

  async getIntegration(
    userId: string,
    provider: IntegrationProvider
  ): Promise<UserIntegration | null> {
    const items = await readJsonOrDefault<UserIntegration[]>(
      this.userFilePath(userId, "integrations.json"),
      []
    );
    return (
      items.find(
        (item) => item.userId === userId && item.provider === provider
      ) ?? null
    );
  }

  async saveIntegration(
    userId: string,
    integration: UserIntegration
  ): Promise<UserIntegration> {
    const scoped: UserIntegration = { ...integration, userId };
    const items = await readJsonOrDefault<UserIntegration[]>(
      this.userFilePath(userId, "integrations.json"),
      []
    );
    const owned = items.filter((item) => item.userId === userId);
    const index = owned.findIndex(
      (item) => item.provider === scoped.provider
    );
    const next =
      index === -1
        ? [...owned, scoped]
        : owned.map((item, idx) => (idx === index ? scoped : item));
    await atomicWriteJson(
      this.userFilePath(userId, "integrations.json"),
      next
    );
    return scoped;
  }

  async deleteIntegration(
    userId: string,
    provider: IntegrationProvider
  ): Promise<boolean> {
    const items = await readJsonOrDefault<UserIntegration[]>(
      this.userFilePath(userId, "integrations.json"),
      []
    );
    const owned = items.filter((item) => item.userId === userId);
    const next = owned.filter((item) => item.provider !== provider);
    if (next.length === owned.length) return false;
    await atomicWriteJson(
      this.userFilePath(userId, "integrations.json"),
      next
    );
    return true;
  }

  async getUserSettings(userId: string): Promise<UserSettings> {
    const filePath = this.userFilePath(userId, "settings.json");
    const saved = await readJsonOrDefault<UserSettings | null>(filePath, null);
    if (!saved || saved.userId !== userId) {
      return {
        userId,
        openTracking: false,
        autoCalendar: false,
        agentMode: "ask",
        lastReplySyncAt: null,
        updatedAt: new Date(0).toISOString(),
      };
    }
    return {
      userId,
      openTracking: Boolean(saved.openTracking),
      autoCalendar: Boolean(saved.autoCalendar),
      agentMode: saved.agentMode === "auto" ? "auto" : "ask",
      lastReplySyncAt: saved.lastReplySyncAt ?? null,
      updatedAt: saved.updatedAt ?? new Date(0).toISOString(),
    };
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
    const current = await this.getUserSettings(userId);
    const next: UserSettings = {
      userId,
      openTracking:
        patch.openTracking !== undefined
          ? patch.openTracking
          : current.openTracking,
      autoCalendar:
        patch.autoCalendar !== undefined
          ? patch.autoCalendar
          : current.autoCalendar,
      agentMode:
        patch.agentMode !== undefined ? patch.agentMode : current.agentMode,
      lastReplySyncAt:
        patch.lastReplySyncAt !== undefined
          ? patch.lastReplySyncAt
          : current.lastReplySyncAt,
      updatedAt: new Date().toISOString(),
    };
    await atomicWriteJson(this.userFilePath(userId, "settings.json"), next);
    return next;
  }

  async listApiTokens(userId: string): Promise<ApiToken[]> {
    const items = await readJsonOrDefault<ApiToken[]>(
      this.userFilePath(userId, "api-tokens.json"),
      []
    );
    return items
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getApiToken(userId: string, id: string): Promise<ApiToken | null> {
    const items = await this.listApiTokens(userId);
    return items.find((item) => item.id === id) ?? null;
  }

  async getApiTokenByHash(hash: string): Promise<ApiToken | null> {
    const trimmed = hash.trim().toLowerCase();
    if (!trimmed) return null;
    const indexPath = path.join(this.runtimeDataDir, "api-tokens.json");
    const index = await readJsonOrDefault<Record<string, string>>(
      indexPath,
      {}
    );
    const userId = index[trimmed];
    if (!userId) return null;
    const items = await this.listApiTokens(userId);
    return items.find((item) => item.hash === trimmed) ?? null;
  }

  async saveApiToken(userId: string, token: ApiToken): Promise<ApiToken> {
    const scoped: ApiToken = {
      ...token,
      userId,
      hash: token.hash.trim().toLowerCase(),
      lastUsedAt: token.lastUsedAt ?? null,
      expiresAt: token.expiresAt ?? null,
      revokedAt: token.revokedAt ?? null,
    };
    const items = await this.listApiTokens(userId);
    const next = upsertById(items, scoped);
    await atomicWriteJson(this.userFilePath(userId, "api-tokens.json"), next);

    const indexPath = path.join(this.runtimeDataDir, "api-tokens.json");
    const index = await readJsonOrDefault<Record<string, string>>(
      indexPath,
      {}
    );
    if (index[scoped.hash] !== userId) {
      index[scoped.hash] = userId;
      await atomicWriteJson(indexPath, index);
    }
    return scoped;
  }

  async listPendingSends(userId: string): Promise<PendingSend[]> {
    const items = await readJsonOrDefault<PendingSend[]>(
      this.userFilePath(userId, "pending-sends.json"),
      []
    );
    return items
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getPendingSend(
    userId: string,
    id: string
  ): Promise<PendingSend | null> {
    const items = await this.listPendingSends(userId);
    return items.find((item) => item.id === id) ?? null;
  }

  async savePendingSend(
    userId: string,
    pendingSend: PendingSend
  ): Promise<PendingSend> {
    const scoped: PendingSend = {
      ...pendingSend,
      userId,
      idempotencyKey: pendingSend.idempotencyKey ?? null,
      resolvedAt: pendingSend.resolvedAt ?? null,
      errorMessage: pendingSend.errorMessage ?? null,
      gmailMessageId: pendingSend.gmailMessageId ?? null,
    };
    const items = await this.listPendingSends(userId);
    const next = upsertById(items, scoped);
    await atomicWriteJson(
      this.userFilePath(userId, "pending-sends.json"),
      next
    );
    return scoped;
  }

  async listTasks(userId: string): Promise<Task[]> {
    const items = await readJsonOrDefault<Task[]>(
      this.userFilePath(userId, "tasks.json"),
      []
    );
    return items
      .filter((item) => item.userId === userId)
      .sort((a, b) => {
        const dueCmp = a.dueAt.localeCompare(b.dueAt);
        if (dueCmp !== 0) return dueCmp;
        return a.createdAt.localeCompare(b.createdAt);
      });
  }

  async getTask(userId: string, id: string): Promise<Task | null> {
    const items = await this.listTasks(userId);
    return items.find((item) => item.id === id) ?? null;
  }

  async saveTask(userId: string, task: Task): Promise<Task> {
    const scoped: Task = {
      ...task,
      userId,
      draftId: task.draftId ?? null,
      personId: task.personId ?? null,
      notes: task.notes ?? "",
      calendarEventId: task.calendarEventId ?? null,
      calendarSyncedAt: task.calendarSyncedAt ?? null,
    };
    const items = await this.listTasks(userId);
    const next = upsertById(items, scoped);
    await atomicWriteJson(this.userFilePath(userId, "tasks.json"), next);
    return scoped;
  }

  async deleteTask(userId: string, id: string): Promise<boolean> {
    const items = await this.listTasks(userId);
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) return false;
    await atomicWriteJson(this.userFilePath(userId, "tasks.json"), next);
    return true;
  }

  async listDoNotContact(userId: string): Promise<DoNotContactEntry[]> {
    const items = await readJsonOrDefault<DoNotContactEntry[]>(
      this.userFilePath(userId, "do-not-contact.json"),
      []
    );
    return items
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveDoNotContact(
    userId: string,
    entry: DoNotContactEntry
  ): Promise<DoNotContactEntry> {
    const normalized = entry.entry.trim().toLowerCase();
    const scoped: DoNotContactEntry = {
      ...entry,
      userId,
      entry: normalized,
      reason: entry.reason ?? null,
    };
    const items = await this.listDoNotContact(userId);
    const existingIdx = items.findIndex((item) => item.entry === normalized);
    let next: DoNotContactEntry[];
    let saved: DoNotContactEntry;
    if (existingIdx !== -1) {
      saved = {
        ...items[existingIdx]!,
        kind: scoped.kind,
        reason: scoped.reason,
      };
      next = items.map((item, idx) => (idx === existingIdx ? saved : item));
    } else {
      saved = scoped;
      next = [saved, ...items];
    }
    await atomicWriteJson(
      this.userFilePath(userId, "do-not-contact.json"),
      next
    );
    return saved;
  }

  async deleteDoNotContact(userId: string, id: string): Promise<boolean> {
    const items = await this.listDoNotContact(userId);
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) return false;
    await atomicWriteJson(
      this.userFilePath(userId, "do-not-contact.json"),
      next
    );
    return true;
  }

  async listSentEmails(userId: string): Promise<SentEmailRecord[]> {
    const items = await readJsonOrDefault<SentEmailRecord[]>(
      this.userFilePath(userId, "sent-emails.json"),
      []
    );
    return items.filter((item) => item.userId === userId);
  }

  async getSentEmailByDraftId(
    userId: string,
    draftId: string
  ): Promise<SentEmailRecord | null> {
    const items = await this.listSentEmails(userId);
    return items.find((item) => item.draftId === draftId) ?? null;
  }

  async getSentEmailByIdempotencyKey(
    userId: string,
    idempotencyKey: string
  ): Promise<SentEmailRecord | null> {
    const items = await this.listSentEmails(userId);
    return items.find((item) => item.idempotencyKey === idempotencyKey) ?? null;
  }

  async getSentEmailByOpenToken(
    token: string
  ): Promise<SentEmailRecord | null> {
    const trimmed = token.trim();
    if (!trimmed) return null;
    const indexPath = path.join(this.runtimeDataDir, "open-tokens.json");
    const index = await readJsonOrDefault<Record<string, string>>(
      indexPath,
      {}
    );
    const userId = index[trimmed];
    if (!userId) return null;
    const items = await this.listSentEmails(userId);
    return items.find((item) => item.openToken === trimmed) ?? null;
  }

  async saveSentEmail(
    userId: string,
    record: SentEmailRecord
  ): Promise<SentEmailRecord> {
    const scoped: SentEmailRecord = { ...record, userId };
    const items = await this.listSentEmails(userId);
    const next = upsertById(items, scoped);
    await atomicWriteJson(this.userFilePath(userId, "sent-emails.json"), next);
    if (scoped.openToken) {
      const indexPath = path.join(this.runtimeDataDir, "open-tokens.json");
      const index = await readJsonOrDefault<Record<string, string>>(
        indexPath,
        {}
      );
      if (index[scoped.openToken] !== userId) {
        index[scoped.openToken] = userId;
        await atomicWriteJson(indexPath, index);
      }
    }
    return scoped;
  }

  async listEmailOpens(
    userId: string,
    sentEmailId?: string
  ): Promise<EmailOpenRecord[]> {
    const items = await readJsonOrDefault<EmailOpenRecord[]>(
      this.userFilePath(userId, "email-opens.json"),
      []
    );
    const owned = items.filter((item) => item.userId === userId);
    if (!sentEmailId) return owned;
    return owned.filter((item) => item.sentEmailId === sentEmailId);
  }

  async saveEmailOpen(
    userId: string,
    open: EmailOpenRecord
  ): Promise<EmailOpenRecord> {
    const scoped: EmailOpenRecord = { ...open, userId };
    const items = await this.listEmailOpens(userId);
    const next = upsertById(items, scoped);
    await atomicWriteJson(this.userFilePath(userId, "email-opens.json"), next);
    return scoped;
  }
}

let cachedStore: { key: string; store: OverlapStore } | null = null;

/** Creates a file-backed OverlapStore rooted at the provided directory. */
export function createFileStore(runtimeDataDir?: string): OverlapStore {
  return new FileOverlapStore(runtimeDataDir);
}

/**
 * Single store factory.
 * Returns DrizzleOverlapStore (PostgreSQL) when DATABASE_URL is set,
 * otherwise falls back to the local `.data/` JSON file store.
 */
export function createStore(): OverlapStore {
  const databaseUrl = getDatabaseUrl();
  if (databaseUrl) {
    return createDrizzleStore(databaseUrl);
  }
  return createFileStore();
}

export function getStore(): OverlapStore {
  const key = getDatabaseUrl() ?? "file";
  if (cachedStore?.key !== key) {
    cachedStore = { key, store: createStore() };
  }
  return cachedStore.store;
}
