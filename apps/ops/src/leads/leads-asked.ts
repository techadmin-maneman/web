// What the Leads page is narrowed to, as its address has it, so a list narrowed one way can be bookmarked or sent to a
// colleague: "/leads?step=lost&source=meta_ads". A name or a number searched for is never in it.

import { keepAddress } from "@maneman/ui/page-address";
import { isOneOf } from "@rules/lib/one-of.ts";
import { CHANNEL_CODES } from "@rules/policy/channels.ts";
import { LEAD_STEPS } from "@rules/policy/leads.ts";
import type { LeadFind } from "./leads-api.ts";

export type LeadQuery = Omit<LeadFind, "text">;

export const PATCHES = ["wears", "none", "not_asked"] as const;
export const FOLLOW_UPS = ["due", "overdue", "none"] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CURSOR = /^[\w-]{1,200}$/;

/** The list as the address narrows it, and its page while `paged`; anything the API would refuse is left out. */
export function leadQueryOf(search: string, paged: boolean): LeadQuery {
  const asked = new URLSearchParams(search);
  const step = asked.get("step");
  const source = asked.get("source");
  const patch = asked.get("patch");
  const followUp = asked.get("follow_up");
  const city = asked.get("city")?.trim() ?? "";
  const [from, to, cursor] = [asked.get("joined_from"), asked.get("joined_to"), asked.get("cursor")];
  const owner = asked.get("owner");
  return {
    ...(isOneOf(LEAD_STEPS, step) ? { step } : {}),
    ...(city === "" ? {} : { city }),
    ...(isOneOf(CHANNEL_CODES, source) ? { source } : {}),
    ...(owner === null ? {} : { owner }),
    ...(isOneOf(PATCHES, patch) ? { patch } : {}),
    ...(isOneOf(FOLLOW_UPS, followUp) && step !== "lost" ? { follow_up: followUp } : {}),
    ...(from !== null && DAY.test(from) ? { joined_from: from } : {}),
    ...(to !== null && DAY.test(to) ? { joined_to: to } : {}),
    ...(paged && cursor !== null && CURSOR.test(cursor) ? { cursor } : {}),
  };
}

/** The address of the list narrowed so, kept in this history entry without a reload. */
export function keepLeadQuery(query: LeadQuery): void {
  const asked = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) asked.set(name, value);
  const search = asked.toString();
  keepAddress(search === "" ? location.pathname : `${location.pathname}?${search}`);
}
