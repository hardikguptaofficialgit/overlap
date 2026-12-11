import { getStore, type OverlapStore, type PersonWithCompany } from "@/lib/store";
import type { Draft, PendingSend } from "@/lib/types";

export interface EnrichedPendingSend extends PendingSend {
  body: string | null;
  personName: string | null;
  companyName: string | null;
}

export function enrichPendingSends({
  requests,
  drafts,
  peopleMap,
}: {
  requests: PendingSend[];
  drafts: Draft[];
  peopleMap: Map<string, PersonWithCompany>;
}): EnrichedPendingSend[] {
  const draftMap = new Map(drafts.map((d) => [d.id, d]));
  return requests.map((req) => {
    const draft = draftMap.get(req.draftId);
    const personRecord = draft ? peopleMap.get(draft.personId) : undefined;
    return {
      ...req,
      body: draft?.body ?? null,
      personName: personRecord?.person.name ?? null,
      companyName: personRecord?.company.name ?? null,
    };
  });
}

export async function listEnrichedPendingSends(
  userId: string,
  store: OverlapStore = getStore()
): Promise<EnrichedPendingSend[]> {
  const [requests, drafts, people] = await Promise.all([
    store.listPendingSends(userId),
    store.listDrafts(userId),
    store.listPeople(),
  ]);
  const peopleMap = new Map(people.map((p) => [p.person.id, p]));
  return enrichPendingSends({ requests, drafts, peopleMap });
}
