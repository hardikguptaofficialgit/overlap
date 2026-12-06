import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

type RawSearchParams = Record<string, string | string[] | undefined>;

async function SignInAliasRedirect({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await connection();
  const resolved = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(resolved)) {
    if (typeof value === "string") {
      query.set(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        query.append(key, item);
      }
    }
  }
  const suffix = query.toString();
  redirect(suffix ? `/sign-in?${suffix}` : "/sign-in");
  return null;
}

export default function SignInAliasPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  return (
    <Suspense fallback={null}>
      <SignInAliasRedirect searchParams={searchParams} />
    </Suspense>
  );
}
