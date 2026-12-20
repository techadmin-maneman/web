// Another brand's hair patch as the client's app says it, on Home (./HairSystemBlock.tsx) and on Your hair patch
// (./HairSystemScreen.tsx): known by its brand, its type and its months, any of which nobody may have said
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).

import { shortMonth } from "@maneman/web-kit/dates";
import { PATCH_NAMES } from "@rules/config/patch-kinds.ts";
import type { components } from "../api-schema.ts";
import { hairSystems } from "../content.ts";
import { monthsWorn } from "./month-worn.ts";

type TheirPatch = components["schemas"]["TheirPatch"];

/** "Norvane, Active": its brand and its type, or the one there is. */
export function theirName({ brand, kind }: Pick<TheirPatch, "brand" | "kind">): string {
  const type = kind === "none" || kind === "not_known" || kind === "other" ? null : PATCH_NAMES[kind];
  const known = [brand, type].filter((part) => part !== null);
  return known.length === 0 ? hairSystems.anotherBrands : known.join(", ");
}

/** When one was worn, "Apr 2026 to Oct 2026 · 6 months": by the month, as its days are not known. */
export function theirSpan(patch: Pick<TheirPatch, "fitted_month" | "came_off">, today: string): string {
  const { fitted_month: from, came_off: cameOff } = patch;
  const until = cameOff === null ? null : shortMonth(cameOff.slice(0, 7));
  if (from === null) return until === null ? hairSystems.wornNow : hairSystems.wornUntil(until);
  const months = monthsWorn(`${from}-01`, `${(cameOff ?? today).slice(0, 7)}-01`);
  return hairSystems.span(shortMonth(from), until, months);
}
