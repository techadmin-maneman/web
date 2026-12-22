// What the stock costs us, at each item's unit cost: read only for someone who may.

import { useLoad } from "@maneman/ui/useLoad";
import type { Consumables } from "../api.ts";
import { itemsApi } from "../items/index.ts";
import { useAccess } from "../lib/access.ts";
import { unitCosts, type UnitCosts } from "./kept-stock.ts";

/** Null for someone who may not read it; `unread` while it loads, or `failed`. */
export type Costs = { readonly at: UnitCosts } | "unread" | "failed" | null;

/** A read the person may not make, answered at once as refused, so nothing is asked of the API. */
const unread = () => Promise.resolve({ ok: false as const, status: 403, requestId: null });

export function useCosts(): Costs {
  const mayRead = useAccess().mayCall("GET /api/consumables");
  const [loaded] = useLoad<Consumables>(mayRead ? itemsApi.consumables : unread);
  if (!mayRead) return null;
  if (loaded.state === "failed") return "failed";
  const at = unitCosts(loaded);
  return at === null ? "unread" : { at };
}
