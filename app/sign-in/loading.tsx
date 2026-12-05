import { ClayRouteSkeleton } from "@/components/ui/clay-skeleton";

export default function SignInLoading() {
  return <ClayRouteSkeleton rows={2} label="Loading sign-in" />;
}
