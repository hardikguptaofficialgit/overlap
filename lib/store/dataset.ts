import startupsDataset from "@/data/startups.json";
import { filterCompanies } from "@/lib/filters";
import type {
  Company,
  Person,
  StartupDataset,
  StartupDatasetMeta,
} from "@/lib/types";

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

interface ParsedStartupDataset {
  meta: StartupDatasetMeta;
  companies: Company[];
  companyMap: Map<string, Company>;
  people: PersonWithCompany[];
  personMap: Map<string, PersonWithCompany>;
  foundersByCompany: Map<string, Person[]>;
}

let cachedDataset: ParsedStartupDataset | null = null;

function getDataset(): ParsedStartupDataset {
  if (cachedDataset) return cachedDataset;

  const parsed = startupsDataset as StartupDataset;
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

  cachedDataset = {
    meta: parsed.meta,
    companies,
    companyMap,
    people,
    personMap,
    foundersByCompany,
  };
  return cachedDataset;
}

function matchesText(haystack: string[], needle: string): boolean {
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  return haystack.some((field) => field.toLowerCase().includes(q));
}

/**
 * Shared read-only startup/founder dataset methods backed by the bundled
 * `data/startups.json` module (zero runtime filesystem reads or writes).
 */
export class ReadOnlyDatasetStore {
  async getDatasetMeta(): Promise<StartupDatasetMeta> {
    return getDataset().meta;
  }

  async listCompanies(filter?: CompanyFilter): Promise<Company[]> {
    const { companies } = getDataset();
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
    return getDataset().companyMap.get(id) ?? null;
  }

  async getCompanyWithFounders(
    id: string
  ): Promise<{ company: Company; founders: Person[] } | null> {
    const { companyMap, foundersByCompany } = getDataset();
    const company = companyMap.get(id);
    if (!company) return null;
    return {
      company,
      founders: foundersByCompany.get(id) ?? [],
    };
  }

  async listPeople(filter?: PeopleFilter): Promise<PersonWithCompany[]> {
    const { people } = getDataset();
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
    return getDataset().personMap.get(id) ?? null;
  }

  async searchPeople(query: string): Promise<PersonWithCompany[]> {
    return this.listPeople({ query });
  }

  async listSectors(): Promise<string[]> {
    const { companies } = getDataset();
    return Array.from(new Set(companies.map((c) => c.sector))).sort();
  }

  async listCities(): Promise<string[]> {
    const { companies } = getDataset();
    return Array.from(new Set(companies.map((c) => c.city))).sort();
  }

  async listStages(): Promise<string[]> {
    const { companies } = getDataset();
    return Array.from(new Set(companies.map((c) => c.stage))).sort();
  }
}
