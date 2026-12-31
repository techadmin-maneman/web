// A price as the client app writes it (apps/app/src/lib/money.ts): on the pay step, the late fee, each visit a
// client may choose between, and the Payments tab. What is charged, GST included, leads; once GST applies its split
// sits beneath. While GST is nothing, or no rate was recorded, there is one figure and nothing dangles after
// it.

import { describe, expect, it } from "vitest";
import { priceFigures } from "../../../apps/app/src/lib/money.ts";
import { plain } from "./plain-text.ts";

describe("a price’s figures", () => {
  it("leads with what is charged and gives the GST split beneath once GST applies", () => {
    expect(plain(priceFigures({ amount_ex_gst: 3000000, amount: 3540000 }))).toEqual({
      amount: "Rs. 35,400",
      split: "Rs. 30,000 + Rs. 5,400 GST",
    });
  });

  it("splits in whole rupees: the figure before GST to the nearest rupee, and GST the rest", () => {
    // Rs. 21,000 with its 18% in it is Rs. 17,796.61 before GST.
    expect(plain(priceFigures({ amount_ex_gst: 1_779_661, amount: 2_100_000 }).split)).toBe(
      "Rs. 17,797 + Rs. 3,203 GST",
    );
    expect(plain(priceFigures({ amount_ex_gst: 17_797, amount: 21_000 }).split)).toBe("Rs. 178 + Rs. 32 GST");
    // Rs. 1 is Rs. 0.85 before GST: no "Rs. 1 + Rs. 0 GST".
    expect(priceFigures({ amount_ex_gst: 85, amount: 100 })).toEqual({ amount: "Rs. 1", split: null });
  });

  it("gives one figure while GST is nothing, as on staging", () => {
    expect(priceFigures({ amount_ex_gst: 200000, amount: 200000 })).toEqual({ amount: "Rs. 2,000", split: null });
  });

  it("gives one figure, never a split at a guessed rate, where no rate was recorded", () => {
    expect(priceFigures({ amount_ex_gst: null, amount: 3540000 })).toEqual({ amount: "Rs. 35,400", split: null });
  });
});
