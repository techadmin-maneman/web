// What a package is made of and what its visits cost (src/policy/packages.ts, docs/decisions/0211-packages.md), and
// the service visit and replacements a client on one is offered (src/policy/services.ts): every replacement still
// sold, and a package no longer sold its own clients' alone.

import { describe, expect, it } from "vitest";
import { lowestPrice, partsOf, priceOfParts, serviceNameOf } from "../../../src/policy/packages.ts";
import { forPackage, offeredTo, retiredPackagesOn } from "../../../src/policy/services.ts";

const price = (amountExGst: number, gstPercent: number) => ({
  amount_ex_gst: amountExGst,
  amount: Math.round((amountExGst * (100 + gstPercent)) / 100),
  gst_percent: gstPercent,
});

/** A price as ops set it: what the client pays, its GST in it. */
const paid = (amount: number, gstPercent: number) => ({
  amount_ex_gst: Math.round((amount * 100) / (100 + gstPercent)),
  amount,
  gst_percent: gstPercent,
});

describe("a visit's price from its parts", () => {
  it("adds what the client pays for each part, at the GST of the first, what the visit is chiefly for", () => {
    expect(priceOfParts([paid(2_980_000, 18), paid(220_000, 5)])).toEqual({
      amount_ex_gst: 2_711_864,
      amount: 3_200_000,
      gst_percent: 18,
    });
  });

  // Rs. 29,800 and Rs. 2,200, each set with its GST in it, make Rs. 32,000, not a paisa either way.
  it("keeps round parts round at 18%", () => {
    expect(priceOfParts([paid(2_980_000, 18), paid(220_000, 18)])?.amount).toBe(3_200_000);
  });

  it("is no price where a part has none: nothing is sold at no price", () => {
    expect(priceOfParts([price(2_980_000, 0), null])).toBeNull();
    expect(priceOfParts([null, price(220_000, 0)])).toBeNull();
    expect(priceOfParts([])).toBeNull();
  });

  it("starts a package's first fit from its cheapest hair system", () => {
    expect(lowestPrice([price(3_000_000, 0), price(2_500_000, 0), price(4_000_000, 0)])).toMatchObject({
      amount_ex_gst: 2_500_000,
    });
    expect(lowestPrice([])).toBeNull();
  });
});

// A first fit or replacement is shown as its hair system and its service visit (ADR 0361).
describe("a fitting's price in its parts", () => {
  it("is the hair system and the service visit, adding up to the price to the paisa, GST in each", () => {
    expect(partsOf(paid(3_120_000, 18), paid(120_000, 18))).toEqual({
      hair_system: { amount_ex_gst: 2_542_373, amount: 3_000_000, gst_percent: 18 },
      service_visit: paid(120_000, 18),
    });
  });

  // One line on the invoice, at the hair patch's rate, though the visit sold by itself is taxed less (ADR 0415).
  it("carries the whole's GST in both, whatever the service visit is sold at by itself", () => {
    const whole = priceOfParts([paid(3_000_000, 18), paid(120_000, 5)]);
    expect(whole).toEqual({ amount: 3_120_000, amount_ex_gst: 2_644_068, gst_percent: 18 });
    expect(partsOf(whole, paid(120_000, 5))?.service_visit).toEqual(paid(120_000, 18));
  });

  it("has no parts where either price is missing, or the service visit costs more than the whole", () => {
    expect(partsOf(null, paid(120_000, 18))).toBeNull();
    expect(partsOf(paid(3_120_000, 18), null)).toBeNull();
    expect(partsOf(paid(100_000, 18), paid(120_000, 18))).toBeNull();
  });
});

describe("a package's services", () => {
  it("are named from it: its first fit is the package, the others add their kind", () => {
    expect(serviceNameOf("Mane Man Essential", "first_fit")).toBe("Mane Man Essential");
    expect(serviceNameOf("Mane Man Essential", "service")).toBe("Mane Man Essential service visit");
    expect(serviceNameOf("Mane Man Essential", "replacement")).toBe("Mane Man Essential replacement");
  });

  it("offer a client their package's service visit and replacement, else the standard ones, and pass others", () => {
    const services = [
      { kind: "consultation", tier: "standard" },
      { kind: "first_fit", tier: "essential" },
      { kind: "service", tier: "standard" },
      { kind: "service", tier: "essential" },
      { kind: "replacement", tier: "standard" },
      { kind: "replacement", tier: "essential" },
    ] as const;
    expect(forPackage(services, "essential").map((each) => `${each.kind}/${each.tier}`)).toEqual([
      "consultation/standard",
      "first_fit/essential",
      "service/essential",
      "replacement/essential",
    ]);
    expect(forPackage(services, null).map((each) => `${each.kind}/${each.tier}`)).toEqual([
      "consultation/standard",
      "first_fit/essential",
      "service/standard",
      "replacement/standard",
    ]);
  });
});

describe("the replacements a client may choose", () => {
  const service = (kind: "first_fit" | "service" | "replacement", tier: string, retired: string | null = null) => ({
    kind,
    tier,
    retired_date: retired,
  });
  // Classic stopped selling on 1 November; Essential and Natural are sold.
  const all = [
    service("first_fit", "essential"),
    service("first_fit", "classic", "2026-11-01"),
    service("first_fit", "natural"),
    service("service", "essential"),
    service("service", "classic"),
    service("replacement", "essential"),
    service("replacement", "classic"),
    service("replacement", "natural"),
  ];
  const offered = all.filter((each) => each.kind !== "first_fit");
  const choices = (on: string, theirs: string | null) =>
    offeredTo(offered, retiredPackagesOn(all, on), theirs).map((each) => `${each.kind}/${each.tier}`);

  it("are every one still sold, and a package no longer sold only for those on it", () => {
    expect([...retiredPackagesOn(all, "2026-11-01")]).toEqual(["classic"]);
    expect(choices("2026-11-01", "essential")).toEqual([
      "service/essential",
      "replacement/essential",
      "replacement/natural",
    ]);
    expect(choices("2026-11-01", "classic")).toEqual([
      "service/classic",
      "replacement/essential",
      "replacement/classic",
      "replacement/natural",
    ]);
    // Before it stopped selling, everyone may choose it.
    expect(choices("2026-10-31", null)).toEqual([
      "service/essential",
      "replacement/essential",
      "replacement/classic",
      "replacement/natural",
    ]);
  });
});
