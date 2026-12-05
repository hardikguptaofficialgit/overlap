import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function CompaniesLoading() {
  return <ClayRouteSkeleton rows={4} label="Loading companies directory" />;
}
