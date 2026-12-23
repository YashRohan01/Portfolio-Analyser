import { useQuery } from "@tanstack/react-query";
import { useKnown } from "../components/Skeleton";
import { assetsApi } from "../api/assets";
import { ownedKindsOutline } from "./outlines";

/** The types of other assets the user has, for the menu and for choosing between them. */
export function useOwnedKinds() {
  const { data, error } = useQuery({ queryKey: ["owned-kinds"], queryFn: assetsApi.kinds });
  const known = useKnown(data, ownedKindsOutline);
  return { kinds: error && !data ? [] : known, waiting: !data };
}
