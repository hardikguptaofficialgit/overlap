import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SKILL_DICTIONARY_COUNT,
  cleanFactValue,
  extractFromAnswers,
  extractFromText,
} from "./extract";
import { SAMPLE_CV_TEXT } from "./sample-cv";

describe("extractFromText", () => {
  it("keeps skill dictionary around 120+ skills and respects word boundaries", () => {
    assert.ok(
      SKILL_DICTIONARY_COUNT >= 115,
      `Expected >= 115 skills, got ${SKILL_DICTIONARY_COUNT}`
    );

    const noGoText = "I am good at going above and beyond with JavaScript and good design.";
    const noGoFacts = extractFromText(noGoText);
    const skillValues = noGoFacts
      .filter((f) => f.kind === "skill")
      .map((f) => f.value);

    assert.ok(!skillValues.includes("Go"), '"Go" must not match "good" or "going"');
    assert.ok(!skillValues.includes("Java"), '"Java" must not match "JavaScript"');
    assert.ok(skillValues.includes("JavaScript"));

    const withSkillsText =
      "Stack: TypeScript, ReactJS, Next.js, Postgres, K8s, Golang, C++, ML, GCP, Docker.";
    const withSkillValues = extractFromText(withSkillsText)
      .filter((f) => f.kind === "skill")
      .map((f) => f.value);

    for (const expected of [
      "TypeScript",
      "React",
      "Next.js",
      "PostgreSQL",
      "Kubernetes",
      "Go",
      "C++",
      "Machine Learning",
      "GCP",
      "Docker",
    ]) {
      assert.ok(
        withSkillValues.includes(expected),
        `Expected skill "${expected}" in [${withSkillValues.join(", ")}]`
      );
    }
  });

  it("detects Indian and global schools via dictionary and degree/institute patterns", () => {
    const text = `
      Education
      B.Tech Computer Science, IIT Bombay (2021 - 2025)
      Minor in Economics, Miranda House, University of Delhi
      Summer exchange, Stanford University
      M.Tech AI, Greenfield Institute of Technology
      Earlier studied at NIT Warangal and BITS Pilani
    `;
    const eduFacts = extractFromText(text)
      .filter((f) => f.kind === "education")
      .map((f) => f.value);

    assert.ok(eduFacts.includes("IIT Bombay"));
    assert.ok(eduFacts.includes("Miranda House"));
    assert.ok(eduFacts.includes("University of Delhi"));
    assert.ok(eduFacts.includes("Stanford University"));
    assert.ok(eduFacts.includes("NIT Warangal"));
    assert.ok(eduFacts.includes("BITS Pilani"));
    assert.ok(
      eduFacts.some((v) => v.includes("Greenfield Institute of Technology")),
      "Expected pattern fallback for unlisted Institute"
    );
  });

  it("detects companies from Experience sections, 'at <Org>', and startups.json without false matches", () => {
    const text = `
      Summary
      Built a time-slice scheduler and worked at Acme Rocketry on telemetry.

      Experience
      Software Engineer Intern | Nimbus Ledger | May 2024 - Jul 2024
      - Built reconciliation APIs and cut latency.

      Product Analyst - Postman - 2023
      - Analyzed API usage funnels.

      Education
      B.Tech, VIT Vellore
    `;
    const companyFacts = extractFromText(text)
      .filter((f) => f.kind === "company")
      .map((f) => f.value);

    assert.ok(companyFacts.includes("Nimbus Ledger"));
    assert.ok(companyFacts.includes("Acme Rocketry"));
    assert.ok(companyFacts.includes("Postman"));
    assert.ok(
      !companyFacts.includes("Slice"),
      'Lowercase "time-slice" must not match "Slice"'
    );

    const singleLine = extractFromText(
      "B.Tech IIT Bombay Software Engineer at Razorpay TypeScript React"
    );
    const singleCompanies = singleLine
      .filter((f) => f.kind === "company")
      .map((f) => f.value);
    assert.deepEqual(singleCompanies, ["Razorpay"]);
  });

  it("dedupes, trims, and caps extracted fact values", () => {
    const text = `
      Skills: TypeScript, typescript, TS, React, React.js
      Education:   IIT Delhi  
      Education: Indian Institute of Technology Delhi
    `;
    const facts = extractFromText(text);
    const tsFacts = facts.filter(
      (f) => f.kind === "skill" && f.value === "TypeScript"
    );
    const iitdFacts = facts.filter(
      (f) => f.kind === "education" && f.value === "IIT Delhi"
    );
    assert.equal(tsFacts.length, 1);
    assert.equal(iitdFacts.length, 1);

    const longValue = cleanFactValue(`  ${"word ".repeat(40)}  `);
    assert.ok(longValue.length <= 120);
    assert.ok(!longValue.startsWith(" ") && !longValue.endsWith(" "));
  });

  it("extracts education, company/skill, and interest facts from the bundled sample CV", () => {
    const facts = extractFromText(SAMPLE_CV_TEXT);
    assert.ok(facts.every((f) => f.source === "cv"));
    assert.ok(facts.some((f) => f.kind === "education"));
    assert.ok(facts.some((f) => f.kind === "company" || f.kind === "skill"));
    assert.ok(facts.some((f) => f.kind === "interest"));
  });
});

describe("extractFromAnswers", () => {
  it("splits interests on commas, newlines, and 'and', tags source as 'answer', and dedupes", () => {
    const facts = extractFromAnswers({
      hometown: "  Pune  ",
      collegeCity: "Mumbai",
      activities: "Open-source CLI tools, robotics club\nHackathon mentoring",
      interests: "Fintech, developer tools and running\nDeveloper Tools, cricket",
      targetSectors: ["Fintech", "Dev Tools"],
    });

    assert.ok(facts.every((f) => f.source === "answer"));

    const locations = facts
      .filter((f) => f.kind === "location")
      .map((f) => f.value);
    assert.deepEqual(locations, ["Pune", "Mumbai"]);

    const interests = facts
      .filter((f) => f.kind === "interest")
      .map((f) => f.value);
    assert.ok(interests.includes("Fintech"));
    assert.ok(interests.includes("developer tools"));
    assert.ok(interests.includes("running"));
    assert.ok(interests.includes("cricket"));
    assert.ok(interests.includes("Dev Tools"));
    // "Fintech" from interests + targetSectors and "developer tools" twice must be deduped
    assert.equal(
      interests.filter((v) => v.toLowerCase() === "fintech").length,
      1
    );
    assert.equal(
      interests.filter((v) => v.toLowerCase() === "developer tools").length,
      1
    );

    const others = facts
      .filter((f) => f.kind === "other")
      .map((f) => f.value);
    assert.ok(others.includes("Open-source CLI tools"));
    assert.ok(others.includes("robotics club"));
    assert.ok(others.includes("Hackathon mentoring"));
  });
});
