import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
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

export interface CompanyFilter {
  query?: string;
  sector?: string;
  city?: string;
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
  getProfile(): Promise<Profile | null>;
  saveProfile(profile: Profile): Promise<Profile>;
  listFacts(personId?: string): Promise<Fact[]>;
  saveFact(fact: Fact): Promise<Fact>;
  replaceProfileFacts(facts: Fact[]): Promise<Fact[]>;
  deleteFact(id: string): Promise<boolean>;
  listMatches(): Promise<Match[]>;
  saveMatches(matches: Match[]): Promise<Match[]>;
  listDrafts(): Promise<Draft[]>;
  getDraft(id: string): Promise<Draft | null>;
  saveDraft(draft: Draft): Promise<Draft>;
  listOutreachEvents(): Promise<OutreachEvent[]>;
  saveOutreachEvent(event: OutreachEvent): Promise<OutreachEvent>;
}

const STARTUPS_DATA_PATH = path.join(process.cwd(), "data", "startups.json");
const RUNTIME_DATA_DIR = path.join(process.cwd(), ".data");

function matchesText(haystack: string[], needle: string): boolean {
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  return haystack.some((field) => field.toLowerCase().includes(q));
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tmpPath, filePath);
}

async function readJsonOrDefault<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return fallback;
    }
    throw error;
  }
}

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) return [...items, item];
  const next = [...items];
  next[index] = item;
  return next;
}

class FileOverlapStore implements OverlapStore {
  private datasetPromise: Promise<{
    meta: StartupDatasetMeta;
    companies: Company[];
    companyMap: Map<string, Company>;
    people: PersonWithCompany[];
    personMap: Map<string, PersonWithCompany>;
    foundersByCompany: Map<string, Person[]>;
  }> | null = null;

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

  private filePath(name: string): string {
    return path.join(RUNTIME_DATA_DIR, name);
  }

  async getDatasetMeta(): Promise<StartupDatasetMeta> {
    const { meta } = await this.loadDataset();
    return meta;
  }

  async listCompanies(filter?: CompanyFilter): Promise<Company[]> {
    const { companies } = await this.loadDataset();
    const sector = filter?.sector?.trim();
    const city = filter?.city?.trim();
    const query = filter?.query?.trim() ?? "";

    return companies.filter((company) => {
      if (sector && company.sector.toLowerCase() !== sector.toLowerCase()) {
        return false;
      }
      if (city && company.city.toLowerCase() !== city.toLowerCase()) {
        return false;
      }
      return matchesText(
        [company.name, company.sector, company.city, company.oneLiner],
        query
      );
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

  async getProfile(): Promise<Profile | null> {
    return readJsonOrDefault<Profile | null>(this.filePath("profile.json"), null);
  }

  async saveProfile(profile: Profile): Promise<Profile> {
    await atomicWriteJson(this.filePath("profile.json"), profile);
    return profile;
  }

  async listFacts(personId?: string): Promise<Fact[]> {
    const facts = await readJsonOrDefault<Fact[]>(this.filePath("facts.json"), []);
    if (!personId) return facts;
    return facts.filter((fact) => fact.personId === personId);
  }

  async saveFact(fact: Fact): Promise<Fact> {
    const facts = await this.listFacts();
    const next = upsertById(facts, fact);
    await atomicWriteJson(this.filePath("facts.json"), next);
    return fact;
  }

  async replaceProfileFacts(profileFacts: Fact[]): Promise<Fact[]> {
    const existing = await this.listFacts();
    const otherFacts = existing.filter(
      (fact) => fact.personId !== null || fact.companyId !== null
    );
    const next = [...otherFacts, ...profileFacts];
    await atomicWriteJson(this.filePath("facts.json"), next);
    return profileFacts;
  }

  async deleteFact(id: string): Promise<boolean> {
    const existing = await this.listFacts();
    const next = existing.filter((fact) => fact.id !== id);
    if (next.length === existing.length) return false;
    await atomicWriteJson(this.filePath("facts.json"), next);
    return true;
  }

  async listMatches(): Promise<Match[]> {
    return readJsonOrDefault<Match[]>(this.filePath("matches.json"), []);
  }

  async saveMatches(matches: Match[]): Promise<Match[]> {
    await atomicWriteJson(this.filePath("matches.json"), matches);
    return matches;
  }

  async listDrafts(): Promise<Draft[]> {
    return readJsonOrDefault<Draft[]>(this.filePath("drafts.json"), []);
  }

  async getDraft(id: string): Promise<Draft | null> {
    const drafts = await this.listDrafts();
    return drafts.find((draft) => draft.id === id) ?? null;
  }

  async saveDraft(draft: Draft): Promise<Draft> {
    const drafts = await this.listDrafts();
    const next = upsertById(drafts, draft);
    await atomicWriteJson(this.filePath("drafts.json"), next);
    return draft;
  }

  async listOutreachEvents(): Promise<OutreachEvent[]> {
    return readJsonOrDefault<OutreachEvent[]>(
      this.filePath("outreach-events.json"),
      []
    );
  }

  async saveOutreachEvent(event: OutreachEvent): Promise<OutreachEvent> {
    const events = await this.listOutreachEvents();
    const next = upsertById(events, event);
    await atomicWriteJson(this.filePath("outreach-events.json"), next);
    return event;
  }
}

let storeInstance: OverlapStore | null = null;

/**
 * Single store factory. Replace FileOverlapStore with a Drizzle/Neon
 * implementation backed by lib/schema.ts when connecting PostgreSQL.
 */
function createStore(): OverlapStore {
  return new FileOverlapStore();
}

export function getStore(): OverlapStore {
  if (!storeInstance) {
    storeInstance = createStore();
  }
  return storeInstance;
}
