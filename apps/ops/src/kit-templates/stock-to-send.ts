// What there is to send, and how much of it: what each place holds, in SKUs, and the figures typed against it.

import { sumOf } from "@maneman/web-kit/figures";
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

/** What a template holds: how many tools, each one counted, and how many SKUs, however many of each. */
export function countsOf(kits: Kits, template: KitTemplate): { readonly tools: number; readonly skus: number } {
  const [tools, consumables] = [true, false].map((tool) =>
    template.lines.filter((line) => (itemOf(kits, line.consumable_code)?.tool === true) === tool),
  );
  return { tools: sumOf(tools ?? [], (line) => line.quantity), skus: consumables?.length ?? 0 };
}

/** Whether a place holds less of a line than the technicians with no kit need, each sent this template. */
export const isShort = (kits: Kits, place: string, line: KitTemplate["lines"][number]): boolean =>
  heldAt(kits, place, line.consumable_code) < line.quantity * kits.joiners.length;

/** How many of a template's kits a place holds enough for, and the item that runs out first. */
export function enoughFor(
  kits: Kits,
  place: string,
  template: KitTemplate,
): { readonly count: number; readonly first: string } | null {
  const [least] = template.lines
    .map((line) => ({
      count: Math.floor(heldAt(kits, place, line.consumable_code) / line.quantity),
      first: itemOf(kits, line.consumable_code)?.name ?? line.consumable_code,
    }))
    .toSorted((a, b) => a.count - b.count);
  return least ?? null;
}

/** Whether they see what things cost us. */
export const seesCosts = (kits: Kits): boolean => kits.items.every((item) => item.sku_cost !== null);

/** What everything in a template costs us, in paise, for those who see it. */
export const costOf = (kits: Kits, template: KitTemplate): number =>
  template.lines.reduce((sum, line) => sum + line.quantity * (itemOf(kits, line.consumable_code)?.sku_cost ?? 0), 0);

/** What is left to send once some technicians are sent their kits: the place holds that much less, and they have one. */
export function afterIssuing(
  kits: Kits,
  sent: {
    readonly people: readonly string[];
    readonly from: string;
    readonly lines: readonly { readonly consumable_code: string; readonly quantity: number }[];
  },
): Kits {
  const each = (code: string) => sent.lines.find((line) => line.consumable_code === code)?.quantity ?? 0;
  return {
    ...kits,
    joiners: kits.joiners.filter((joiner) => !sent.people.includes(joiner.id)),
    held: kits.held.map((held) =>
      held.place_id === sent.from
        ? { ...held, quantity: held.quantity - each(held.consumable_code) * sent.people.length }
        : held,
    ),
  };
}
