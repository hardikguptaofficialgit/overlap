import { apiError } from "@/lib/api-error";
import { requireApiUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import { searchIndexQuerySchema } from "@/lib/validation";

export interface SearchIndexCompany {
  id: string;
  name: string;
  sector: string;
  city: string;
  stage: string;
  oneLiner: string;
}

export interface SearchIndexPerson {
  id: string;
  name: string;
  role: string;
  companyId: string;
  companyName: string;
  sector: string;
  location: string;
}

export interface SearchIndexPayload {
  companies: SearchIndexCompany[];
  people: SearchIndexPerson[];
  meta: {
    companyCount: number;
    peopleCount: number;
    generatedAt: string;
  };
}

let cachedIndexPromise: Promise<SearchIndexPayload> | null = null;

async function getSearchIndex(): Promise<SearchIndexPayload> {
  if (!cachedIndexPromise) {
    cachedIndexPromise = (async () => {
      const store = getStore();
      const [companies, people, meta] = await Promise.all([
        store.listCompanies(),
        store.listPeople(),
        store.getDatasetMeta(),
      ]);

      return {
        companies: companies.map((company) => ({
          id: company.id,
          name: company.name,
          sector: company.sector,
          city: company.city,
          stage: company.stage,
          oneLiner: company.oneLiner,
        })),
        people: people.map(({ person, company }) => ({
          id: person.id,
          name: person.name,
          role: person.role,
          companyId: company.id,
          companyName: company.name,
          sector: company.sector,
          location: person.location,
        })),
        meta: {
          companyCount: companies.length,
          peopleCount: people.length,
          generatedAt: meta.generatedAt,
        },
      };
    })();
  }
  return cachedIndexPromise;
}

export async function GET(request: Request) {
  const { errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const parsed = searchIndexQuerySchema.safeParse({
    q: searchParams.get("q") ?? undefined,
  });
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid search query."
    );
  }

  const index = await getSearchIndex();
  const q = parsed.data.q.toLowerCase();

  if (!q) {
    return Response.json(index, {
      headers: {
        "Cache-Control": "private, max-age=300",
      },
    });
  }

  const companies = index.companies.filter((c) =>
    [c.name, c.sector, c.city, c.stage, c.oneLiner].some((field) =>
      field.toLowerCase().includes(q)
    )
  );
  const people = index.people.filter((p) =>
    [p.name, p.role, p.companyName, p.sector, p.location].some((field) =>
      field.toLowerCase().includes(q)
    )
  );

  return Response.json(
    {
      companies,
      people,
      meta: {
        companyCount: companies.length,
        peopleCount: people.length,
        generatedAt: index.meta.generatedAt,
      },
    } satisfies SearchIndexPayload,
    {
      headers: {
        "Cache-Control": "private, max-age=300",
      },
    }
  );
}
