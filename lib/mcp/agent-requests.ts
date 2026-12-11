import { getStore, type OverlapStore } from "@/lib/store";
import type { PendingSend } from "@/lib/types";

export interface EnrichedPendingSend extends PendingSend {
  body: string | null;
  personName: string | null;
  companyName: string | null;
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
  const draftMap = new Map(drafts.map((d) => [d.id, d]));
  const peopleMap = new Map(people.map((p) => [p.person.id, p]));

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
