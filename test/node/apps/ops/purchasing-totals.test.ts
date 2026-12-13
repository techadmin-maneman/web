// What purchase orders and claims come to (apps/ops/src/purchasing/totals.ts): a sum for each currency, and what was
// cancelled or refused left out unless it is all there is.

import { describe, expect, it } from "vitest";
import { inEachCurrency, leavesSomeOut, standingOnes } from "../../../../apps/ops/src/purchasing/totals.ts";
import { inCurrency } from "../../../../packages/web-kit/money.ts";

const whole = (amount: number, currency: string) => inCurrency(amount, currency).replaceAll(" ", "\u00a0");

describe("a total in each currency", () => {
  it("adds each up by itself, rupees first and the others by name", () => {
    const amounts = [
      { amount: 45_000, currency: "USD" },
      { amount: 12_000_000, currency: "INR" },
      { amount: 5_000, currency: "EUR" },
      { amount: 5_000, currency: "USD" },
    ];
    expect(inEachCurrency(amounts)).toBe(
      [whole(12_000_000, "INR"), whole(5_000, "EUR"), whole(50_000, "USD")].join(" + "),
    );
  });

  it("is the one sum where there is one currency", () => {
    expect(inEachCurrency([{ amount: 100, currency: "INR" }])).toBe(whole(100, "INR"));
  });
});

describe("the rows a total adds up", () => {
  const stands = (state: string) => state !== "cancelled";

  it("leaves out those that came to nothing, and says it does", () => {
    const rows = ["sent", "cancelled", "received"];
    expect(standingOnes(rows, stands)).toEqual(["sent", "received"]);
    expect(leavesSomeOut(rows, stands)).toBe(true);
  });

  it("is every row where all of them stand, or none does", () => {
    for (const rows of [
      ["sent", "received"],
      ["cancelled", "cancelled"],
    ]) {
      expect(standingOnes(rows, stands)).toEqual(rows);
      expect(leavesSomeOut(rows, stands)).toBe(false);
    }
  });
});
