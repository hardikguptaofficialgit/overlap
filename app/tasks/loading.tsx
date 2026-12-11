import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function TasksLoading() {
  return <ClayRouteSkeleton rows={4} label="Loading tasks and calendar..." />;
}
