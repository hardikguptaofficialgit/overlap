import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function MatchesLoading() {
  return <ClayRouteSkeleton rows={5} label="Loading matches..." />;
}
