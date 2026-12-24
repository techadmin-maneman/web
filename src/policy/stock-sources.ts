// Which place a transfer comes from, which place a city's stock goes to, and which supplier an order goes to
// (docs/decisions/0451-what-to-send-or-order.md, points 4, 6 and 7), for ./stock-to-send.ts and ./stock-refills.ts.

import type { PlaceAt, Standing, Terms, Use } from "./stock-moves.ts";

const KIND_RANK = { stockroom: 0, hub: 1, warehouse: 2, kit: 3 } as const;
export const byName = (a: PlaceAt, b: PlaceAt) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.name.localeCompare(b.name);

/** Whether a place is one of a city's own: its stockroom, or a kit in it. */
export function isOf(place: PlaceAt, city: string | null): boolean {
  return (place.kind === "kit" || place.kind === "stockroom") && place.city === city;
}

/** Where a transfer to a place may come from, the first choice first. */
export function sourcesOf(at: Standing, to: PlaceAt | null, city: string | null, withinCity: boolean): PlaceAt[] {
  const zone = city === null ? (to?.zone ?? null) : (at.zones.get(city) ?? null);
  const rank = (place: PlaceAt): number => {
    if (place.kind === "kit") return 3;
    if (place.kind === "stockroom" && place.city === city && city !== null) return 0;
    if (place.kind === "hub" && place.zone === zone && zone !== null) return 0;
    return place.kind === "warehouse" ? 1 : 2;
  };
  return at.places
    .filter((place) => place.id !== to?.id && (withinCity || !place.active || !isOf(place, city)))
    .sort((a, b) => rank(a) - rank(b) || byName(a, b));
}

/** Where a city's stock goes: its stockroom, its zone's hub, else the kit of whoever does the day's visit, if anyone. */
export function cityTo(at: Standing, city: string | null, uses: readonly Use[], day: string | null): PlaceAt | null {
  const open = at.places.filter((place) => place.active);
  const room = open.filter((place) => place.kind === "stockroom" && place.city === city && city !== null);
  const zone = city === null ? null : (at.zones.get(city) ?? null);
  const hub = open.filter((place) => place.kind === "hub" && place.zone === zone && zone !== null);
  const [first] = [...room.sort(byName), ...hub.sort(byName)];
  if (first !== undefined) return first;
  const visit = uses.find((use) => use.technicianId !== null && (day === null || use.day === day));
  return open.find((place) => place.id === visit?.technicianId) ?? null;
}

/** Where an order for a place is delivered: to a kit's city, or the warehouse where that has nowhere; never to a kit. */
export function deliveredTo(at: Standing, to: PlaceAt | null): PlaceAt | null {
  const place = to?.kind === "kit" ? cityTo(at, to.city, [], null) : to;
  return place ?? at.places.find((each) => each.kind === "warehouse") ?? null;
}

/** The kit a visit is met from: once allotted, or where its city keeps no stock and its technician is of another. */
export function kitOf(at: Standing, use: Use): PlaceAt | null {
  if (use.technicianId === null) return null;
  const kit = at.places.find((place) => place.id === use.technicianId && place.active) ?? null;
  return use.allotted || (kit?.city !== use.city && cityTo(at, use.city, [], null) === null) ? kit : null;
}
/** The city a visit counts in: its kit's, where it is met from one. */
export function cityOf(at: Standing, use: Use): string | null {
  const kit = kitOf(at, use);
  return kit === null ? use.city : kit.city;
}

/**
 * The supplier who lists an item cheapest, one who gives both a price and a lead time first, as the Supply plan chooses
 * among those alone.
 */
export function supplierOf(terms: readonly Terms[], code: string): Terms | undefined {
  return terms
    .filter((each) => each.code === code)
    .sort(
      (a, b) =>
        Number(a.price === null || a.leadDays === null) - Number(b.price === null || b.leadDays === null) ||
        (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER) ||
        (a.leadDays ?? Number.MAX_SAFE_INTEGER) - (b.leadDays ?? Number.MAX_SAFE_INTEGER) ||
        a.supplierId.localeCompare(b.supplierId),
    )[0];
}
