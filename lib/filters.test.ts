import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildFilterUrl,
  countPopoverFilters,
  filterCompanies,
  filterMatches,
  getActiveFilterChips,
} from "./filters";
import type { Company, Person } from "./types";
import { parseFilterParams } from "./validation";

const NOW = new Date("2026-12-05T00:00:00.000Z");

const COMPANIES: Company[] = [
  {
    id: "co-a",
    name: "Alpha Pay",
    website: "https://alphapay.example",
    city: "Bengaluru",
    sector: "Fintech",
    stage: "Series C",
    foundedYear: 2020,
    oneLiner: "Payments API",
    whyWanted: "Scale",
    source: "https://alphapay.example",
    sources: ["https://alphapay.example"],
    verifiedAt: "2026-12-06",
    signals: {
      funding: { round: "Series C", date: "2025-04", source: "https://alphapay.example" },
      hiring: { roles: ["Backend"], source: "https://alphapay.example/careers" },
    },
  },
  {
    id: "co-b",
    name: "Beta Dev",
    website: "https://betadev.example",
    city: "Mumbai",
    sector: "Dev Tools",
    stage: "Seed",
    foundedYear: 2022,
    oneLiner: "CLI observability",
    whyWanted: "OSS",
    source: "https://betadev.example",
    sources: ["https://betadev.example"],
    verifiedAt: "2026-12-06",
    signals: {
      funding: { round: "Seed", date: "2023-05", source: "https://betadev.example" },
    },
  },
  {
    id: "co-c",
    name: "Gamma Health",
    website: "https://gamma.example",
    city: "Bengaluru",
    sector: "AI",
    stage: "Series B",
    foundedYear: 2019,
    oneLiner: "Clinical models",
    whyWanted: "ML",
    source: "https://gamma.example",
    sources: ["https://gamma.example"],
    verifiedAt: "2026-12-06",
    signals: {
      hiring: { roles: ["ML Engineer"], source: "https://gamma.example/careers" },
    },
  },
];

function makePerson(companyId: string, location: string): Person {
  return {
    id: `founder-${companyId}`,
    companyId,
    name: `Founder ${companyId}`,
    role: "Co-founder",
    location,
    education: [],
    experience: [],
    interests: [],
    publicLinks: [],
    email: null,
    emailConfidence: "unknown",
    emailSource: null,
    verified: false,
  };
}

describe("lib/filters & URL param parsing", () => {
  it("parses URL params with zod and handles invalid/array values safely", () => {
    const parsed = parseFilterParams({
      stage: "Series C",
      city: "Bengaluru",
      sector: "Fintech",
      hiring: "1",
      recentFunding: ["true", "0"],
    });
    assert.deepEqual(parsed, {
      q: "",
      stage: "Series C",
      city: "Bengaluru",
      sector: "Fintech",
      hiring: true,
      recentFunding: true,
    });

    const fallback = parseFilterParams({
      hiring: "nope",
      recentFunding: undefined,
    });
    assert.equal(fallback.hiring, false);
    assert.equal(fallback.recentFunding, false);
  });

  it("filters companies by stage, city, sector, hiring, recentFunding, and query", () => {
    assert.deepEqual(
      filterCompanies(COMPANIES, { stage: "Seed" }, NOW).map((c) => c.id),
      ["co-b"]
    );
    assert.deepEqual(
      filterCompanies(COMPANIES, { city: "Bengaluru", sector: "AI" }, NOW).map(
        (c) => c.id
      ),
      ["co-c"]
    );
    assert.deepEqual(
      filterCompanies(COMPANIES, { hiring: true }, NOW).map((c) => c.id),
      ["co-a", "co-c"]
    );
    assert.deepEqual(
      filterCompanies(COMPANIES, { recentFunding: true }, NOW).map((c) => c.id),
      ["co-a"]
    );
    assert.deepEqual(
      filterCompanies(
        COMPANIES,
        { city: "Bengaluru", hiring: true, recentFunding: true },
        NOW
      ).map((c) => c.id),
      ["co-a"]
    );
    assert.deepEqual(
      filterCompanies(COMPANIES, { q: "observability" }, NOW).map((c) => c.id),
      ["co-b"]
    );
  });

  it("filters match rows by stage, city, sector, hiring, and recentFunding", () => {
    const rows = COMPANIES.map((company) => ({
      company,
      person: makePerson(company.id, company.city),
    }));

    assert.deepEqual(
      filterMatches(rows, { hiring: true, city: "Bengaluru" }, NOW).map(
        (r) => r.company.id
      ),
      ["co-a", "co-c"]
    );
    assert.deepEqual(
      filterMatches(rows, { recentFunding: true }, NOW).map((r) => r.company.id),
      ["co-a"]
    );
    assert.deepEqual(
      filterMatches(rows, { stage: "Series B", sector: "Fintech" }, NOW),
      []
    );
  });

  it("builds removable pastel chips and clean URLs", () => {
    const filters = {
      stage: "Series C",
      city: "Bengaluru",
      sector: "Fintech",
      hiring: true,
      recentFunding: true,
      q: "",
    };
    assert.equal(countPopoverFilters(filters), 5);
    const chips = getActiveFilterChips(filters);
    assert.equal(chips.length, 5);
    assert.equal(
      buildFilterUrl("/matches", filters),
      "/matches?stage=Series+C&city=Bengaluru&sector=Fintech&hiring=1&recentFunding=1"
    );
    assert.equal(buildFilterUrl("/matches", {}), "/matches");
  });
});
