import { requireApiUser } from "@/lib/auth/session";
import { buildBoardState } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const store = getStore();
  const [drafts, events, people] = await Promise.all([
    store.listDrafts(user.id),
    store.listOutreachEvents(user.id),
    store.listPeople(),
  ]);

  const peopleMap = new Map(people.map((entry) => [entry.person.id, entry]));
  const board = buildBoardState({ drafts, events, peopleMap });

  return Response.json(board);
}
