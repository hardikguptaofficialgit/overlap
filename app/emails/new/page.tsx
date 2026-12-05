import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import type { Draft } from "@/lib/types";
import { routeIdSchema } from "@/lib/validation";

type RawSearchParams = Record<string, string | string[] | undefined>;

export default async function NewDraftRedirectPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await connection();
  const resolved = await searchParams;
  const rawPersonId = resolved.personId;
  const personIdParam = Array.isArray(rawPersonId)
    ? rawPersonId[0]
    : rawPersonId;

  const user = await requireUser(
    personIdParam
      ? `/emails/new?personId=${encodeURIComponent(personIdParam)}`
      : "/emails/new"
  );

  const validPerson = routeIdSchema.safeParse(personIdParam ?? "");
  if (!validPerson.success) {
    redirect("/emails");
  }

  const store = getStore();
  const personRecord = await store.getPerson(validPerson.data);
  if (!personRecord) {
    redirect("/emails");
  }

  const now = new Date().toISOString();
  const draft: Draft = {
    id: randomUUID(),
    userId: user.id,
    personId: personRecord.person.id,
    companyId: personRecord.company.id,
    subject: "",
    body: "",
    status: "draft",
    createdAt: now,
    updatedAt: now,
  };
  await store.saveDraft(user.id, draft);
  redirect(`/emails/${draft.id}`);
}
