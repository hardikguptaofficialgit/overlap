import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";

async function BackgroundRedirect() {
  await connection();
  await requireUser("/background");
  redirect("/start");
  return null;
}

export default function BackgroundPage() {
  return (
    <Suspense fallback={null}>
      <BackgroundRedirect />
    </Suspense>
  );
}
