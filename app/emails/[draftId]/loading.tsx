import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function DraftDetailLoading() {
  return <ClayRouteSkeleton rows={3} label="Loading draft editor" />;
}
