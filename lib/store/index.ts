import { readFile } from "node:fs/promises";
import path from "node:path";
import { filterCompanies } from "@/lib/filters";
import type {
  Company,
  Draft,
  Fact,
  Match,
  OutreachEvent,
  Person,
  Profile,
  StartupDataset,
  StartupDatasetMeta,
} from "@/lib/types";
import {
  atomicWriteJson,
  readJsonOrDefault,
  safePathSegment,
} from "./json-file";

export interface CompanyFilter {
  query?: string;
  sector?: string;
  city?: string;
  stage?: string;
  hiring?: boolean;
  recentFunding?: boolean;
}

export interface PeopleFilter {
  query?: string;
  sector?: string;
  city?: string;
  companyId?: string;
}

export interface PersonWithCompany {
  person: Person;
  company: Company;
}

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

const STARTUPS_DATA_PATH = path.join(process.cwd(), "data", "startups.json");
export const DEFAULT_RUNTIME_DATA_DIR = path.join(process.cwd(), ".data");

function matchesText(haystack: string[], needle: string): boolean {
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  return haystack.some((field) => field.toLowerCase().includes(q));
}

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) return [...items, item];
  const next = [...items];
  next[index] = item;
  return next;
}

class FileOverlapStore implements OverlapStore {
  private readonly runtimeDataDir: string;

  private datasetPromise: Promise<{
    meta: StartupDatasetMeta;
    companies: Company[];
    companyMap: Map<string, Company>;
    people: PersonWithCompany[];
    personMap: Map<string, PersonWithCompany>;
    foundersByCompany: Map<string, Person[]>;
  }> | null = null;

  constructor(runtimeDataDir = DEFAULT_RUNTIME_DATA_DIR) {
    this.runtimeDataDir = runtimeDataDir;
  }

  private loadDataset() {
    if (!this.datasetPromise) {
      this.datasetPromise = readFile(STARTUPS_DATA_PATH, "utf8").then((raw) => {
        const parsed = JSON.parse(raw) as StartupDataset;
        const companies: Company[] = [];
        const companyMap = new Map<string, Company>();
        const people: PersonWithCompany[] = [];
        const personMap = new Map<string, PersonWithCompany>();
        const foundersByCompany = new Map<string, Person[]>();

        for (const entry of parsed.startups) {
          const { founders, ...company } = entry;
          companies.push(company);
          companyMap.set(company.id, company);

          const normalizedFounders = founders.map((founder) => ({
            ...founder,
            companyId: founder.companyId || company.id,
          }));
          foundersByCompany.set(company.id, normalizedFounders);

          for (const person of normalizedFounders) {
            const record: PersonWithCompany = { person, company };
            people.push(record);
            personMap.set(person.id, record);
          }
        }

        return {
          meta: parsed.meta,
          companies,
          companyMap,
          people,
          personMap,
          foundersByCompany,
        };
      });
    }
    return this.datasetPromise;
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

  async getDatasetMeta(): Promise<StartupDatasetMeta> {
    const { meta } = await this.loadDataset();
    return meta;
  }

  async listCompanies(filter?: CompanyFilter): Promise<Company[]> {
    const { companies } = await this.loadDataset();
    return filterCompanies(companies, {
      q: filter?.query,
      sector: filter?.sector,
      city: filter?.city,
      stage: filter?.stage,
      hiring: filter?.hiring,
      recentFunding: filter?.recentFunding,
    });
  }

  async getCompany(id: string): Promise<Company | null> {
    const { companyMap } = await this.loadDataset();
    return companyMap.get(id) ?? null;
  }

  async getCompanyWithFounders(
    id: string
  ): Promise<{ company: Company; founders: Person[] } | null> {
    const { companyMap, foundersByCompany } = await this.loadDataset();
    const company = companyMap.get(id);
    if (!company) return null;
    return {
      company,
      founders: foundersByCompany.get(id) ?? [],
    };
  }

  async listPeople(filter?: PeopleFilter): Promise<PersonWithCompany[]> {
    const { people } = await this.loadDataset();
    const sector = filter?.sector?.trim();
    const city = filter?.city?.trim();
    const companyId = filter?.companyId?.trim();
    const query = filter?.query?.trim() ?? "";

    return people.filter(({ person, company }) => {
      if (companyId && person.companyId !== companyId) {
        return false;
      }
      if (sector && company.sector.toLowerCase() !== sector.toLowerCase()) {
        return false;
      }
      if (
        city &&
        company.city.toLowerCase() !== city.toLowerCase() &&
        person.location.toLowerCase() !== city.toLowerCase()
      ) {
        return false;
      }
      return matchesText(
        [
          person.name,
          person.role,
          person.location,
          company.name,
          company.sector,
          company.city,
        ],
        query
      );
    });
  }

  async getPerson(id: string): Promise<PersonWithCompany | null> {
    const { personMap } = await this.loadDataset();
    return personMap.get(id) ?? null;
  }

  async searchPeople(query: string): Promise<PersonWithCompany[]> {
    return this.listPeople({ query });
  }

  async listSectors(): Promise<string[]> {
    const { companies } = await this.loadDataset();
    return Array.from(new Set(companies.map((c) => c.sector))).sort();
  }

  async listCities(): Promise<string[]> {
    const { companies } = await this.loadDataset();
    return Array.from(new Set(companies.map((c) => c.city))).sort();
  }

  async listStages(): Promise<string[]> {
    const { companies } = await this.loadDataset();
    return Array.from(new Set(companies.map((c) => c.stage))).sort();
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

let storeInstance: OverlapStore | null = null;

/** Creates a file-backed OverlapStore rooted at the provided directory. */
export function createFileStore(runtimeDataDir?: string): OverlapStore {
  return new FileOverlapStore(runtimeDataDir);
}

/**
 * Single store factory. Replace FileOverlapStore with a Drizzle/Neon
 * implementation backed by lib/schema.ts when connecting PostgreSQL.
 */
function createStore(): OverlapStore {
  return createFileStore();
}

export function getStore(): OverlapStore {
  if (!storeInstance) {
    storeInstance = createStore();
  }
  return storeInstance;
}
