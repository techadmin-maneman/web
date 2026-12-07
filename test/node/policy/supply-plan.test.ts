// The supply plan's rules (src/policy/supply-plan.ts; docs/decisions/0180-supply-plan.md).

import { describe, expect, it } from "vitest";
import {
  coverDays,
  downToSkus,
  lend,
  needOver,
  orderQuantity,
  periodsCovering,
  shortOf,
  spareOf,
  supplierFor,
  upToSkus,
} from "../../../src/policy/supply-plan.ts";

describe("the supply plan", () => {
  it("sees across the supplier's lead time and a period more", () => {
    expect(periodsCovering(14, 7)).toBe(3);
    expect(periodsCovering(0, 7)).toBe(1);
    expect(periodsCovering(10, 7)).toBe(3);
  });

  it("needs what the periods it sees expect, with safety stock from their spreads added as spreads add", () => {
    const forecast = [
      { period: 0, expected: 4, high: 7 },
      { period: 1, expected: 2, high: 6 },
      { period: 2, expected: 9, high: 14 },
    ];
    expect(needOver(forecast, 2)).toEqual({ need: 6, safety: 5 });
  });

  it("is short of what the need and safety stock leave over what can be used, and spares the rest", () => {
    expect(shortOf(3, 6, 5)).toBe(8);
    expect(shortOf(20, 6, 5)).toBe(0);
    expect(spareOf(20, 6, 5)).toBe(9);
    expect(spareOf(3, 6, 5)).toBe(0);
  });

  it("sends a shortfall as the whole SKUs that cover it, from the whole SKUs to spare", () => {
    expect([0, 60, 250, 260].map((units) => upToSkus(units, 250))).toEqual([0, 250, 250, 500]);
    expect([0, 60, 250, 490].map((units) => downToSkus(units, 250))).toEqual([0, 0, 250, 250]);
  });

  it("orders at least the shortfall and the minimum, in whole packs", () => {
    expect(orderQuantity(13, 12, 24)).toBe(24);
    expect(orderQuantity(30, 12, 24)).toBe(36);
    expect(orderQuantity(5, 1, 1)).toBe(5);
  });

  it("lends from the cities with the most to spare to the city furthest short first, and leaves the rest to buy", () => {
    const { loans, short } = lend(
      [
        { city: "Gurgaon", short: 5 },
        { city: "Noida", short: 9 },
      ],
      [
        { city: "Delhi", spare: 6 },
        { city: "Pune", spare: 2 },
      ],
    );
    expect(loans).toEqual([
      { from: "Delhi", to: "Noida", quantity: 6 },
      { from: "Pune", to: "Noida", quantity: 2 },
    ]);
    expect([...short]).toEqual([
      ["Noida", 1],
      ["Gurgaon", 5],
    ]);
  });

  it("counts the days stock lasts against the forecast, its cities' periods added", () => {
    const forecast = [
      { period: 0, expected: 2, high: 3 },
      { period: 0, expected: 1, high: 2 },
      { period: 1, expected: 4, high: 5 },
    ];
    expect(coverDays(forecast, 0, 7)).toBe(0);
    expect(coverDays(forecast, 3, 7)).toBe(7);
    expect(coverDays(forecast, 5, 7)).toBe(10);
    expect(coverDays(forecast, 7, 7)).toBe(Number.POSITIVE_INFINITY);
  });

  it("orders from the cheapest supplier, unless the stock runs out before they could deliver; then the quickest", () => {
    const abroad = { id: "abroad", unit_price: 900, lead_time_days: 42 };
    const local = { id: "local", unit_price: 1_200, lead_time_days: 7 };
    const nearer = { id: "nearer", unit_price: 1_100, lead_time_days: 7 };
    expect(supplierFor([local, abroad], 60)?.id).toBe("abroad");
    expect(supplierFor([local, abroad, nearer], 10)?.id).toBe("nearer");
    expect(supplierFor<typeof local>([], 10)).toBeUndefined();
  });
});
