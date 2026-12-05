import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function PeopleLoading() {
  return <ClayRouteSkeleton rows={4} label="Loading founders directory" />;
}
