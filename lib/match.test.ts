import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { MATCH_WEIGHTS, matchPerson, rankMatches } from "./match";
import {
  listEnrichedMatchesForUser,
  recomputeAndSaveMatchesForUser,
} from "./matches-service";
import { createFileStore } from "./store";
import type { Company, Person } from "./types";

function makeCompany(overrides: Partial<Company> = {}): Company {
  return {
    id: "acme-fin",
    name: "AcmePay",
    website: "https://acmepay.example",
    city: "Bengaluru",
    sector: "Fintech",
    stage: "Seed",
    foundedYear: 2022,
    oneLiner: "Payments infrastructure for small merchants.",
    whyWanted: "High ownership engineering.",
    source: "https://acmepay.example",
    sources: ["https://acmepay.example"],
    verifiedAt: "2026-12-06",
    ...overrides,
  };
}

function makePerson(overrides: Partial<Person> = {}): Person {
  return {
    id: "founder-1",
    companyId: "acme-fin",
    name: "Asha Rao",
    role: "Co-founder & CTO",
    location: "Bengaluru",
    education: [{ school: "KIIT University", degree: "B.Tech" }],
    experience: [{ company: "Microsoft", title: "Software Engineer" }],
    interests: ["Open source", "Chess"],
    publicLinks: ["https://acmepay.example/team"],
    email: null,
    emailConfidence: "unknown",
    emailSource: null,
    verified: false,
    ...overrides,
  };
}

describe("lib/match", () => {
  it("matches college and city aliases such as KIIT == KIIT University and Bangalore == Bengaluru", () => {
    const company = makeCompany({ city: "Bengaluru", sector: "Consumer Tech" });
    const person = makePerson({
      location: "Bengaluru",
      education: [{ school: "KIIT University", degree: "B.Tech" }],
      experience: [{ company: "Flipkart", title: "Product Manager" }],
      interests: [],
    });

    const result = matchPerson(
      {
        facts: [
          { kind: "education", value: "KIIT", source: "cv" },
          { kind: "location", value: "Bangalore", source: "answer" },
        ],
      },
      { person, company }
    );

    assert.equal(
      result.score,
      MATCH_WEIGHTS.education + MATCH_WEIGHTS.location
    );
    assert.equal(result.reasons.length, 2);
    assert.deepEqual(
      result.reasons.map((r) => r.kind),
      ["education", "location"]
    );
    assert.equal(result.reasons[0]?.userFact, "KIIT");
    assert.equal(result.reasons[0]?.personFact, "KIIT University");
    assert.ok(result.reasons[0]?.source.includes("Your CV: KIIT"));
  });

  it("matches ISB and IITB aliases accurately", () => {
    const company = makeCompany({ city: "Mumbai", sector: "AI" });
    const person = makePerson({
      location: "Mumbai",
      education: [
        { school: "Indian School of Business", degree: "MBA" },
        { school: "IIT Bombay", degree: "B.Tech" },
      ],
      experience: [],
      interests: [],
    });

    const result = matchPerson(
      {
        facts: [
          { kind: "education", value: "ISB", source: "cv" },
          { kind: "education", value: "IITB", source: "cv" },
        ],
      },
      { person, company }
    );

    assert.equal(result.reasons.length, 2);
    assert.equal(result.score, MATCH_WEIGHTS.education * 2);
  });

  it("returns zero score and empty reasons when there is no overlap (never invents fake reasons)", () => {
    const company = makeCompany({
      name: "VayuSpace",
      city: "Chennai",
      sector: "Infra",
      oneLiner: "Orbital propulsion hardware.",
      whyWanted: "Rocket engineering.",
    });
    const person = makePerson({
      id: "no-overlap",
      name: "Vikram Nair",
      location: "Chennai",
      education: [{ school: "IIT Madras", degree: "B.Tech" }],
      experience: [{ company: "ISRO", title: "Propulsion Engineer" }],
      interests: ["Rocket propulsion", "Aerospace"],
    });

    const result = matchPerson(
      {
        facts: [
          { kind: "education", value: "KIIT University", source: "cv" },
          { kind: "company", value: "Zomato", source: "cv" },
          { kind: "skill", value: "Figma", source: "cv" },
          { kind: "location", value: "Jaipur", source: "answer" },
          { kind: "interest", value: "Classical music", source: "answer" },
        ],
        targetSectors: ["Consumer Tech"],
      },
      { person, company }
    );

    assert.equal(result.score, 0);
    assert.deepEqual(result.reasons, []);
    assert.deepEqual(result.chips, []);
  });

  it("scores strictly from sector or city when only sector/city overlaps", () => {
    const company = makeCompany({
      city: "Pune",
      sector: "Fintech",
      oneLiner: "Treasury automation for CFOs.",
      whyWanted: "B2B banking workflows.",
    });
    const person = makePerson({
      location: "Pune",
      education: [],
      experience: [],
      interests: [],
    });

    const sectorOnly = matchPerson(
      {
        facts: [{ kind: "skill", value: "Figma", source: "cv" }],
        targetSectors: ["Fintech"],
      },
      { person, company }
    );
    assert.equal(sectorOnly.score, MATCH_WEIGHTS.sector);
    assert.deepEqual(
      sectorOnly.reasons.map((r) => r.kind),
      ["sector"]
    );

    const cityOnly = matchPerson(
      {
        facts: [{ kind: "location", value: "Pune", source: "answer" }],
      },
      { person, company }
    );
    assert.equal(cityOnly.score, MATCH_WEIGHTS.location);
    assert.deepEqual(
      cityOnly.reasons.map((r) => r.kind),
      ["location"]
    );
  });

  it("ranks descending with stable tie-breaks and caps chips at top 3 reasons", () => {
    const company = makeCompany({
      city: "Bengaluru",
      sector: "Dev Tools",
      oneLiner: "GraphQL API tooling and observability.",
    });

    const strongPerson = makePerson({
      id: "p-strong",
      name: "Zoya Khan",
      location: "Bengaluru",
      education: [{ school: "IIT Bombay" }],
      experience: [{ company: "Razorpay", title: "Backend Engineer" }],
      interests: ["Open source"],
    });
    const tieA = makePerson({
      id: "p-tie-a",
      name: "Ananya Sen",
      location: "Bengaluru",
      education: [],
      experience: [],
      interests: [],
    });
    const tieB = makePerson({
      id: "p-tie-b",
      name: "Bharath Iyer",
      location: "Bengaluru",
      education: [],
      experience: [],
      interests: [],
    });

    const input = {
      facts: [
        { kind: "education", value: "IIT Bombay", source: "cv" },
        { kind: "company", value: "Razorpay", source: "cv" },
        { kind: "location", value: "Bengaluru", source: "answer" },
        { kind: "skill", value: "GraphQL", source: "cv" },
        { kind: "interest", value: "Open source", source: "answer" },
      ],
      targetSectors: ["Dev Tools"],
    };

    const run1 = rankMatches(input, [
      { person: tieB, company },
      { person: strongPerson, company },
      { person: tieA, company },
    ]);
    const run2 = rankMatches(input, [
      { person: tieA, company },
      { person: tieB, company },
      { person: strongPerson, company },
    ]);

    assert.deepEqual(
      run1.map((r) => r.person.id),
      ["p-strong", "p-tie-a", "p-tie-b"]
    );
    assert.deepEqual(
      run2.map((r) => r.person.id),
      ["p-strong", "p-tie-a", "p-tie-b"]
    );
    assert.equal(run1[0]!.reasons.length, 6);
    assert.equal(run1[0]!.chips.length, 3);
    assert.deepEqual(
      run1[0]!.chips.map((c) => c.kind),
      ["education", "company", "location"]
    );
  });
});

describe("matches service user isolation", () => {
  let tmpDir: string;

  before(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-match-service-"));
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("computes and isolates persisted matches per user", async () => {
    const store = createFileStore(tmpDir);
    const userA = "user-match-a";
    const userB = "user-match-b";
    const now = new Date().toISOString();

    await store.saveProfile(userA, {
      id: userA,
      userId: userA,
      name: "User A",
      email: null,
      headline: "IIT Roorkee",
      summary: "",
      skills: ["TypeScript"],
      targetSectors: ["Fintech"],
      targetCities: ["Bengaluru"],
      proofOfWork: "",
      cvFileName: null,
      updatedAt: now,
    });
    await store.replaceProfileFacts(userA, [
      {
        id: "f-a-1",
        userId: userA,
        personId: null,
        companyId: null,
        label: "education",
        value: "IIT Roorkee",
        source: "cv",
        verified: true,
        createdAt: now,
      },
      {
        id: "f-a-2",
        userId: userA,
        personId: null,
        companyId: null,
        label: "company",
        value: "Microsoft",
        source: "cv",
        verified: true,
        createdAt: now,
      },
    ]);

    const savedA = await recomputeAndSaveMatchesForUser(userA, store);
    assert.ok(savedA.length > 0);
    assert.equal(savedA[0]?.personId, "shashank-kumar");

    // User B has no profile and sees zero matches
    const resB = await listEnrichedMatchesForUser(userB, store);
    assert.equal(resB.hasProfile, false);
    assert.deepEqual(resB.matches, []);

    const resA = await listEnrichedMatchesForUser(userA, store);
    assert.equal(resA.hasProfile, true);
    assert.ok(resA.matches.length > 0);
    assert.ok(resA.matches[0]!.chips.length > 0);
    assert.ok(resA.matches[0]!.chips.length <= 3);
  });
});
