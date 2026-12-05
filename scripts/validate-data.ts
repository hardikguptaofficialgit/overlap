import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const DATA_PATH = resolve(process.cwd(), "data", "startups.json");
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const URL_RE = /^https?:\/\/.+/;

function fail(message: string): never {
  console.error(`Validation failed: ${message}`);
  process.exit(1);
}

function assertNonEmptyString(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail(`${label} must be a non-empty string`);
  }
}

let raw: unknown;
try {
  raw = JSON.parse(readFileSync(DATA_PATH, "utf8"));
} catch (error) {
  fail(`could not parse ${DATA_PATH}: ${String(error)}`);
}

if (typeof raw !== "object" || raw === null) {
  fail("root JSON value must be an object");
}

const dataset = raw as Record<string, unknown>;
const meta = dataset.meta as Record<string, unknown> | undefined;
const startups = dataset.startups;

if (!meta || typeof meta !== "object") {
  fail("missing top-level meta object");
}
assertNonEmptyString(meta.generatedAt, "meta.generatedAt");
assertNonEmptyString(meta.note, "meta.note");
if (typeof meta.count !== "number") {
  fail("meta.count must be a number");
}

if (!Array.isArray(startups)) {
  fail("startups must be an array");
}
if (startups.length < 40 || startups.length > 50) {
  fail(`startup count must be between 40 and 50 (got ${startups.length})`);
}
if (meta.count !== startups.length) {
  fail(`meta.count (${meta.count}) does not match startups.length (${startups.length})`);
}

const companyIds = new Set<string>();
const founderIds = new Set<string>();
let totalFounders = 0;

for (const [companyIndex, entry] of startups.entries()) {
  if (typeof entry !== "object" || entry === null) {
    fail(`startups[${companyIndex}] must be an object`);
  }
  const company = entry as Record<string, unknown>;
  assertNonEmptyString(company.id, `startups[${companyIndex}].id`);
  if (!SLUG_RE.test(company.id)) {
    fail(`company id "${company.id}" must be a lowercase slug`);
  }
  if (companyIds.has(company.id)) {
    fail(`duplicate company id "${company.id}"`);
  }
  companyIds.add(company.id);

  assertNonEmptyString(company.name, `${company.id}.name`);
  assertNonEmptyString(company.website, `${company.id}.website`);
  if (!URL_RE.test(company.website)) {
    fail(`${company.id}.website must be an http(s) URL`);
  }
  assertNonEmptyString(company.city, `${company.id}.city`);
  assertNonEmptyString(company.sector, `${company.id}.sector`);
  assertNonEmptyString(company.stage, `${company.id}.stage`);
  if (typeof company.foundedYear !== "number" || company.foundedYear < 1990 || company.foundedYear > 2026) {
    fail(`${company.id}.foundedYear must be a valid year`);
  }
  assertNonEmptyString(company.oneLiner, `${company.id}.oneLiner`);
  assertNonEmptyString(company.whyWanted, `${company.id}.whyWanted`);
  assertNonEmptyString(company.source, `${company.id}.source`);
  if (!URL_RE.test(company.source)) {
    fail(`${company.id}.source must be an http(s) URL`);
  }

  if (!Array.isArray(company.founders) || company.founders.length === 0) {
    fail(`${company.id}.founders must be a non-empty array`);
  }

  for (const [founderIndex, rawFounder] of company.founders.entries()) {
    if (typeof rawFounder !== "object" || rawFounder === null) {
      fail(`${company.id}.founders[${founderIndex}] must be an object`);
    }
    const founder = rawFounder as Record<string, unknown>;
    assertNonEmptyString(founder.id, `${company.id}.founders[${founderIndex}].id`);
    if (!SLUG_RE.test(founder.id)) {
      fail(`founder id "${founder.id}" must be a lowercase slug`);
    }
    if (founderIds.has(founder.id)) {
      fail(`duplicate founder id "${founder.id}"`);
    }
    founderIds.add(founder.id);

    assertNonEmptyString(founder.companyId, `${founder.id}.companyId`);
    if (founder.companyId !== company.id) {
      fail(`${founder.id}.companyId ("${founder.companyId}") must match parent company id ("${company.id}")`);
    }

    assertNonEmptyString(founder.name, `${founder.id}.name`);
    assertNonEmptyString(founder.role, `${founder.id}.role`);
    assertNonEmptyString(founder.location, `${founder.id}.location`);

    if (!Array.isArray(founder.education)) {
      fail(`${founder.id}.education must be an array`);
    }
    for (const edu of founder.education) {
      if (typeof edu !== "object" || edu === null) {
        fail(`${founder.id}.education entries must be objects`);
      }
      assertNonEmptyString((edu as Record<string, unknown>).school, `${founder.id}.education.school`);
    }

    if (!Array.isArray(founder.experience)) {
      fail(`${founder.id}.experience must be an array`);
    }
    for (const exp of founder.experience) {
      if (typeof exp !== "object" || exp === null) {
        fail(`${founder.id}.experience entries must be objects`);
      }
      const expObj = exp as Record<string, unknown>;
      assertNonEmptyString(expObj.company, `${founder.id}.experience.company`);
      assertNonEmptyString(expObj.title, `${founder.id}.experience.title`);
    }

    if (!Array.isArray(founder.interests)) {
      fail(`${founder.id}.interests must be an array`);
    }
    if (!Array.isArray(founder.publicLinks)) {
      fail(`${founder.id}.publicLinks must be an array`);
    }
    for (const link of founder.publicLinks) {
      assertNonEmptyString(link, `${founder.id}.publicLinks item`);
      if (!URL_RE.test(link)) {
        fail(`${founder.id}.publicLinks item must be an http(s) URL`);
      }
    }

    if (founder.email !== null) {
      fail(`${founder.id}.email must be null in the unverified sample dataset`);
    }
    if (founder.emailConfidence !== "unknown") {
      fail(`${founder.id}.emailConfidence must be "unknown"`);
    }
    if (founder.emailSource !== null) {
      fail(`${founder.id}.emailSource must be null`);
    }
    if (founder.verified !== false) {
      fail(`${founder.id}.verified must be false`);
    }

    totalFounders += 1;
  }
}

console.log(
  `Validated ${startups.length} startups and ${totalFounders} founders in data/startups.json.`
);
