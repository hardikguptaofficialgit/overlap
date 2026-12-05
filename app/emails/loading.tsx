import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function EmailsLoading() {
  return <ClayRouteSkeleton rows={2} label="Loading email drafts" />;
}
