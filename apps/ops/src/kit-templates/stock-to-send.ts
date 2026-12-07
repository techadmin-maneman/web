// What there is to send, and how much of it: what each place holds, in SKUs, and the figures typed against it.

import type { Kits, KitTemplate } from "./kits-api.ts";

const WHOLE = /^\d{1,3}$/;

/** A figure as typed: nothing typed is none, and anything but a whole figure is not one. */
export function figureOf(typed: string): number | null {
  const text = typed.trim();
  if (text === "") return 0;
  return WHOLE.test(text) ? Number(text) : null;
}

/** How many SKUs of an item a place holds to send. */
export const heldAt = (kits: Kits, place: string, code: string): number =>
  kits.held.find((each) => each.place_id === place && each.consumable_code === code)?.quantity ?? 0;

export const itemOf = (kits: Kits, code: string) => kits.items.find((item) => item.code === code);

/** How many of a template's tools, or its consumables, it holds. */
export const countOf = (kits: Kits, template: KitTemplate, tools: boolean): number =>
  template.lines
    .filter((line) => (itemOf(kits, line.consumable_code)?.tool === true) === tools)
    .reduce((sum, line) => sum + line.quantity, 0);

/** What everything in a template costs us, in paise. */
export const costOf = (kits: Kits, template: KitTemplate): number =>
  template.lines.reduce((sum, line) => sum + line.quantity * (itemOf(kits, line.consumable_code)?.sku_cost ?? 0), 0);
