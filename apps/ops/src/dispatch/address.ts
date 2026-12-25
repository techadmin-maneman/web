// The board's place in the address: the week, the city, the search, and the visit whose drawer is open. A link opens
// the board there, and Back from a client's page finds it as it was left.

import { keepAddress } from "@maneman/ui/page-address";
import { useLayoutEffect } from "react";
import type { BoardQuery } from "../api.ts";
import { dispatchPath } from "../route.ts";

/**
 * Writes the board's place into the address as it changes, in place of the entry there, so Back takes no extra step.
 * Drawn before the visit's drawer: on a phone that has an entry of its own, which a link followed from it takes the
 * place of, so the visit is given to the page's entry first.
 */
export function AddressKeeps(props: {
  readonly query: BoardQuery;
  readonly find: string;
  readonly visit: string | null;
}): null {
  const { find, visit } = props;
  const { from, city } = props.query;
  useLayoutEffect(() => {
    keepAddress(dispatchPath({ from, city, find, visit }));
  }, [from, city, find, visit]);
  return null;
}
