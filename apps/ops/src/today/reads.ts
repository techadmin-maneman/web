// How a home on Today reads what it shows: only what the person's calls go ahead on, so a home asks the API nothing it
// would refuse them, and nothing until it is the home shown.

import { useLoad } from "@maneman/ui/useLoad";
import type { Answer } from "../api.ts";
import { notPermitted, useAccess, type OpsCall } from "../lib/access.ts";

/** What a read answered, null where it has not, and whether it is still out: a call that would be refused is not. */
export interface Read<T> {
  readonly value: T | null;
  readonly pending: boolean;
}

/** A read, and whether it is still out, so what it fills can hold its room meanwhile. */
export function useReadState<T>(read: () => Promise<Answer<T>>, call: OpsCall): Read<T> {
  const access = useAccess();
  const may = access.mayCall(call);
  const [loaded] = useLoad(may ? read : notPermitted<T>);
  return { value: loaded.state === "loaded" ? loaded.value : null, pending: may && loaded.state === "loading" };
}
