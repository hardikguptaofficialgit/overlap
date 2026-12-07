import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const DATA_PATH = resolve(process.cwd(), "data", "startups.json");
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const URL_RE = /^https?:\/\/.+/;
const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_RE = /^\d{4}$/;
const VERIFIED_DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const ALLOWED_SIGNAL_KEYS = new Set(["funding", "hiring", "news"]);

function fail(message: string): never {
  console.error(`Validation failed: ${message}`);
  process.exit(1);
}

function assertNonEmptyString(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail(`${label} must be a non-empty string`);
  }
}

function assertNoEmail(value: string, label: string) {
  if (EMAIL_RE.test(value)) {
    fail(`${label} must not contain email addresses`);
  }
}

function assertYearMonth(
  value: unknown,
  label: string,
  maxYearMonth?: string,
  allowYearOnly = false
): asserts value is string {
  assertNonEmptyString(value, label);
  if (allowYearOnly && YEAR_RE.test(value)) {
    const year = Number(value);
    if (year < 1990 || year > 2026) {
      fail(`${label} year must be between 1990 and 2026`);
    }
    if (maxYearMonth && year > Number(maxYearMonth.slice(0, 4))) {
      fail(`${label} ("${value}") cannot be after signalsCheckedAt ("${maxYearMonth}")`);
    }
    return;
  }
  if (!YEAR_MONTH_RE.test(value)) {
    fail(`${label} must be formatted as YYYY-MM (got "${value}")`);
  }
  const year = Number(value.slice(0, 4));
  if (year < 1990 || year > 2026) {
    fail(`${label} year must be between 1990 and 2026`);
  }
  if (maxYearMonth && value > maxYearMonth) {
    fail(`${label} ("${value}") cannot be after signalsCheckedAt ("${maxYearMonth}")`);
  }
}

function assertVerifiedDate(value: unknown, label: string): asserts value is string {
  assertNonEmptyString(value, label);
  const match = VERIFIED_DATE_RE.exec(value);
  if (!match) {
    fail(`${label} must be formatted as YYYY-MM-DD (got "${value}")`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    fail(`${label} is not a valid calendar date ("${value}")`);
  }
  if (value < "2026-01-01") {
    fail(`${label} ("${value}") must be on or after 2026-01-01`);
  }
  const today = new Date().toISOString().slice(0, 10);
  if (value > today) {
    fail(`${label} ("${value}") cannot be in the future (after ${today})`);
  }
}

function validateSignals(
  signals: unknown,
  companyId: string,
  maxYearMonth: string
) {
  if (typeof signals !== "object" || signals === null || Array.isArray(signals)) {
    fail(`${companyId}.signals must be an object when present`);
  }
  const obj = signals as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_SIGNAL_KEYS.has(key)) {
      fail(`${companyId}.signals has unsupported key "${key}"`);
    }
  }

  if (obj.funding !== undefined) {
    if (typeof obj.funding !== "object" || obj.funding === null || Array.isArray(obj.funding)) {
      fail(`${companyId}.signals.funding must be an object`);
    }
    const f = obj.funding as Record<string, unknown>;
    assertNonEmptyString(f.round, `${companyId}.signals.funding.round`);
    assertNoEmail(f.round, `${companyId}.signals.funding.round`);
    if (f.amount !== undefined) {
      assertNonEmptyString(f.amount, `${companyId}.signals.funding.amount`);
      assertNoEmail(f.amount, `${companyId}.signals.funding.amount`);
    }
    assertYearMonth(f.date, `${companyId}.signals.funding.date`, maxYearMonth);
    assertNonEmptyString(f.source, `${companyId}.signals.funding.source`);
    if (!URL_RE.test(f.source)) {
      fail(`${companyId}.signals.funding.source must be an http(s) URL`);
    }
    assertNoEmail(f.source, `${companyId}.signals.funding.source`);
  }

  if (obj.hiring !== undefined) {
    if (typeof obj.hiring !== "object" || obj.hiring === null || Array.isArray(obj.hiring)) {
      fail(`${companyId}.signals.hiring must be an object`);
    }
    const h = obj.hiring as Record<string, unknown>;
    if (!Array.isArray(h.roles) || h.roles.length === 0) {
      fail(`${companyId}.signals.hiring.roles must be a non-empty array`);
    }
    for (const [idx, role] of h.roles.entries()) {
      assertNonEmptyString(role, `${companyId}.signals.hiring.roles[${idx}]`);
      assertNoEmail(role, `${companyId}.signals.hiring.roles[${idx}]`);
    }
    assertNonEmptyString(h.source, `${companyId}.signals.hiring.source`);
    if (!URL_RE.test(h.source)) {
      fail(`${companyId}.signals.hiring.source must be an http(s) URL`);
    }
    assertNoEmail(h.source, `${companyId}.signals.hiring.source`);
  }

  if (obj.news !== undefined) {
    if (typeof obj.news !== "object" || obj.news === null || Array.isArray(obj.news)) {
      fail(`${companyId}.signals.news must be an object`);
    }
    const n = obj.news as Record<string, unknown>;
    assertNonEmptyString(n.title, `${companyId}.signals.news.title`);
    assertNoEmail(n.title, `${companyId}.signals.news.title`);
    assertYearMonth(n.date, `${companyId}.signals.news.date`, maxYearMonth, true);
    assertNonEmptyString(n.source, `${companyId}.signals.news.source`);
    if (!URL_RE.test(n.source)) {
      fail(`${companyId}.signals.news.source must be an http(s) URL`);
    }
    assertNoEmail(n.source, `${companyId}.signals.news.source`);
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
assertNonEmptyString(meta.signalsCheckedAt, "meta.signalsCheckedAt");
const checkedDate = new Date(meta.signalsCheckedAt);
if (Number.isNaN(checkedDate.getTime())) {
  fail("meta.signalsCheckedAt must be a valid ISO date string");
}
const maxYearMonth = meta.signalsCheckedAt.slice(0, 7);
assertYearMonth(maxYearMonth, "meta.signalsCheckedAt prefix");
assertNonEmptyString(meta.note, "meta.note");
if (!meta.note.toLowerCase().includes("verified") || !meta.note.toLowerCase().includes("sources")) {
  fail("meta.note must note verification against public sources");
}
if (typeof meta.count !== "number") {
  fail("meta.count must be a number");
}

if (!Array.isArray(startups)) {
  fail("startups must be an array");
}
if (startups.length < 40 || startups.length > 200) {
  fail(`startup count must be between 40 and 200 (got ${startups.length})`);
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
  assertNoEmail(company.oneLiner, `${company.id}.oneLiner`);
  assertNonEmptyString(company.whyWanted, `${company.id}.whyWanted`);
  assertNoEmail(company.whyWanted, `${company.id}.whyWanted`);
  assertNonEmptyString(company.source, `${company.id}.source`);
  if (!URL_RE.test(company.source)) {
    fail(`${company.id}.source must be an http(s) URL`);
  }
  assertNoEmail(company.source, `${company.id}.source`);

  if (!Array.isArray(company.sources) || company.sources.length === 0) {
    fail(`${company.id}.sources must be a non-empty array of URLs`);
  }
  for (const [sourceIdx, src] of company.sources.entries()) {
    assertNonEmptyString(src, `${company.id}.sources[${sourceIdx}]`);
    if (!URL_RE.test(src)) {
      fail(`${company.id}.sources[${sourceIdx}] must be an http(s) URL`);
    }
    assertNoEmail(src, `${company.id}.sources[${sourceIdx}]`);
  }
  assertVerifiedDate(company.verifiedAt, `${company.id}.verifiedAt`);

  if (company.signals !== undefined) {
    validateSignals(company.signals, company.id, maxYearMonth);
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
    assertNoEmail(founder.name, `${founder.id}.name`);
    assertNonEmptyString(founder.role, `${founder.id}.role`);
    assertNoEmail(founder.role, `${founder.id}.role`);
    assertNonEmptyString(founder.location, `${founder.id}.location`);
    assertNoEmail(founder.location, `${founder.id}.location`);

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
      assertNoEmail(link, `${founder.id}.publicLinks item`);
    }

    if (founder.email !== null) {
      fail(`${founder.id}.email must be null (no emails stored)`);
    }
    if (founder.emailConfidence !== "unknown") {
      fail(`${founder.id}.emailConfidence must be "unknown"`);
    }
    if (founder.emailSource !== null) {
      fail(`${founder.id}.emailSource must be null`);
    }
    if (founder.verified !== true) {
      fail(`${founder.id}.verified must be true`);
    }

    totalFounders += 1;
  }
}

console.log(
  `Validated ${startups.length} startups and ${totalFounders} founders in data/startups.json.`
);
