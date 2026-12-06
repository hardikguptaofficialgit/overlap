import path from "node:path";
import { getDatabaseUrl } from "@/lib/db";
import type {
  Company,
  Draft,
  Fact,
  Match,
  OutreachEvent,
  Person,
  Profile,
  StartupDatasetMeta,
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
