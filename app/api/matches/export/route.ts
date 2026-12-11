import { requireApiUser } from "@/lib/auth/session";
import { toCsv } from "@/lib/export/csv";
import { filterMatches } from "@/lib/filters";
import { type EnrichedMatch, listEnrichedMatchesForUser } from "@/lib/matches-service";
import { getStore } from "@/lib/store";
import { parseFilterParams } from "@/lib/validation";

function formatUtcDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const url = new URL(request.url);
  const rawParams: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    rawParams[key] = value;
  }
  const filters = parseFilterParams(rawParams);

  const store = getStore();
  const matchResult = await listEnrichedMatchesForUser(user.id, store);
  const visibleMatches = filterMatches(matchResult.matches, filters);

  const csv = toCsv<EnrichedMatch>(visibleMatches, [
    { key: "name", header: "name", value: (m) => m.person.name },
    { key: "title", header: "title", value: (m) => m.person.role },
    { key: "company", header: "company", value: (m) => m.company.name },
    {
      key: "city",
      header: "city",
      value: (m) => m.person.location || m.company.city,
    },
    { key: "sector", header: "sector", value: (m) => m.company.sector },
    { key: "stage", header: "stage", value: (m) => m.company.stage },
    { key: "score", header: "score", value: (m) => m.score },
    {
      key: "emailConfidence",
      header: "email confidence",
      value: (m) => m.person.emailConfidence,
    },
    {
      key: "reasons",
      header: "reasons",
      value: (m) => m.reasons.map((r) => r.label).join("; "),
    },
  ]);

  const filename = `overlap-matches-${formatUtcDate()}.csv`;
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
