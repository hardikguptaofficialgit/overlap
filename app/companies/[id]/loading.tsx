import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function CompanyDetailLoading() {
  return <ClayRouteSkeleton rows={3} label="Loading company details" />;
}
