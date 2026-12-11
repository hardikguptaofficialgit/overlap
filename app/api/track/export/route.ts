import { requireApiUser } from "@/lib/auth/session";
import { toCsv } from "@/lib/export/csv";
import { type BoardCard, loadUserBoardState } from "@/lib/outreach/board";
import { getStore } from "@/lib/store";

function formatUtcDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

interface BoardExportRow {
  card: BoardCard;
  openedAt: string;
}

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const store = getStore();
  const [board, opens] = await Promise.all([
    loadUserBoardState(user.id, store),
    store.listEmailOpens(user.id),
  ]);

  const firstOpenedByDraft = new Map<string, string>();
  for (const open of opens) {
    const existing = firstOpenedByDraft.get(open.draftId);
    if (!existing || open.openedAt < existing) {
      firstOpenedByDraft.set(open.draftId, open.openedAt);
    }
  }

  const allCards = [
    ...board.columns.drafted,
    ...board.columns.sent,
    ...board.columns.replied,
  ];
  const rows: BoardExportRow[] = allCards.map((card) => ({
    card,
    openedAt: firstOpenedByDraft.get(card.draftId) ?? "",
  }));

  const csv = toCsv<BoardExportRow>(rows, [
    { key: "founder", header: "founder", value: (r) => r.card.personName },
    { key: "company", header: "company", value: (r) => r.card.companyName },
    { key: "status", header: "status", value: (r) => r.card.column },
    { key: "subject", header: "subject", value: (r) => r.card.subject },
    { key: "sentAt", header: "sentAt", value: (r) => r.card.sentAt ?? "" },
    { key: "openedAt", header: "openedAt", value: (r) => r.openedAt },
    {
      key: "repliedAt",
      header: "repliedAt",
      value: (r) => r.card.repliedAt ?? "",
    },
    {
      key: "nextFollowUp",
      header: "next follow-up",
      value: (r) =>
        r.card.nextFollowUpTask?.dueAt ?? r.card.followUp?.nextDueAt ?? "",
    },
  ]);

  const filename = `overlap-board-${formatUtcDate()}.csv`;
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
