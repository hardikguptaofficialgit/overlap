import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function StartLoading() {
  return <ClayRouteSkeleton rows={3} label="Loading onboarding..." />;
}
