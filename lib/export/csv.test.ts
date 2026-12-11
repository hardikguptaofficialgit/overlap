import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escapeCsvCell, formatKolkataDate, toCsv } from "./csv";

describe("lib/export/csv", () => {
  it("quotes commas, inner quotes, and newlines per RFC 4180 and uses CRLF line ends", () => {
    const csv = toCsv(
      [
        {
          name: 'Aarav "Ace", Rao',
          note: "Line 1\nLine 2",
          score: 85,
        },
      ],
      [
        { key: "name", header: "name" },
        { key: "note", header: "note" },
        { key: "score", header: "score" },
      ]
    );

    assert.equal(csv.includes("\r\n"), true);
    const lines = csv.split("\r\n");
    assert.equal(lines[0], "name,note,score");
    assert.equal(lines[1], '"Aarav ""Ace"", Rao","Line 1\nLine 2",85');
  });

  it("prefixes cells starting with =, +, -, or @ with a single quote to block formula injection", () => {
    assert.equal(escapeCsvCell("=CMD()"), "'=CMD()");
    assert.equal(escapeCsvCell("+1+1"), "'+1+1");
    assert.equal(escapeCsvCell("-2+3"), "'-2+3");
    assert.equal(escapeCsvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(escapeCsvCell("=1,2"), "\"'=1,2\"");
    assert.equal(escapeCsvCell(null), "");
    assert.equal(escapeCsvCell(undefined), "");
  });

  it("formats filename date in Asia/Kolkata local time", () => {
    assert.equal(
      formatKolkataDate(new Date("2026-12-11T20:00:00Z")),
      "2026-12-12"
    );
    assert.equal(
      formatKolkataDate(new Date("2026-12-11T18:29:59Z")),
      "2026-12-11"
    );
    assert.equal(
      formatKolkataDate(new Date("2026-12-11T18:30:00Z")),
      "2026-12-12"
    );
  });
});
