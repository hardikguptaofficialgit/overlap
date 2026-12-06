"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Hides the app navigation header on the public landing page ("/"). */
export function ShellHeaderGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") {
    return null;
  }
  return <>{children}</>;
}
