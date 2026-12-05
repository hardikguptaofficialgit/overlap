import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function PersonDetailLoading() {
  return <ClayRouteSkeleton rows={3} label="Loading founder profile" />;
}
