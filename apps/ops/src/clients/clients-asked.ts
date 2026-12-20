// What the list of clients is narrowed to, as its address has it: "/clients?view=booked&source=meta_ads".

import { keepAddress } from "@maneman/ui/page-address";
import { isOneOf } from "@rules/lib/one-of.ts";
import { CHANNEL_CODES } from "@rules/policy/channels.ts";
import type { ClientListQuery } from "../api.ts";

const VIEWS = ["booked", "nothing_booked", "needs"] as const;
export const LAST_VISITS = ["within_30", "within_90", "over_90"] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURSOR = /^[\w-]{1,200}$/;

/** The list as the address narrows it, from its first page or the page it names; anything it would refuse is left out. */
export function clientQueryOf(search: string, paged = true): ClientListQuery {
  const asked = new URLSearchParams(search);
  const [view, source, lastVisit] = [asked.get("view"), asked.get("source"), asked.get("last_visit")];
  const [from, to, cursor] = [asked.get("joined_from"), asked.get("joined_to"), asked.get("cursor")];
  const link = asked.get("link");
  const own = asked.get("hair_patch") === "own";
  const typed = (name: "city" | "package" | "care_person") => {
    const value = asked.get(name)?.trim() ?? "";
    return value === "" ? {} : { [name]: value };
  };
  return {
    ...(isOneOf(VIEWS, view) ? { view } : {}),
    ...typed("city"),
    ...(isOneOf(CHANNEL_CODES, source) ? { source } : {}),
    ...typed("package"),
    ...typed("care_person"),
    ...(isOneOf(LAST_VISITS, lastVisit) ? { last_visit: lastVisit } : {}),
    ...(from !== null && DAY.test(from) ? { joined_from: from } : {}),
    ...(to !== null && DAY.test(to) ? { joined_to: to } : {}),
    ...(link !== null && ID.test(link) ? { link } : {}),
    ...(own ? { hair_patch: "own" as const } : {}),
    ...(paged && cursor !== null && CURSOR.test(cursor) ? { cursor } : {}),
  };
}

/**
 * Leads, for an address that asks Clients for the leads, who are on a page of their own, narrowed as it was; null for
 * any other.
 */
export function leadsAskedFor(search: string): string | null {
  const asked = new URLSearchParams(search);
  if (asked.get("view") !== "lead") return null;
  asked.delete("view");
  asked.delete("cursor");
  return asked.size === 0 ? "/leads" : `/leads?${asked.toString()}`;
}

/** The address of the list narrowed so, kept in this history entry without a reload. */
export function keepClientQuery(query: ClientListQuery): void {
  const asked = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) asked.set(name, value);
  const search = asked.toString();
  keepAddress(search === "" ? location.pathname : `${location.pathname}?${search}`);
}
