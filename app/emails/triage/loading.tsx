import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function DraftTriageLoading() {
  return <ClayRouteSkeleton rows={3} label="Loading triage queue..." />;
}
