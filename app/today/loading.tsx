import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function TodayLoading() {
  return <ClayRouteSkeleton rows={5} label="Loading today's queue..." />;
}
