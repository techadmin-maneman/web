// Words that leave an app as written keep their plain spaces: a WhatsApp message the client sends, a note the console
// stores, a place's name a file carries back to be matched. A non-breaking space (packages/web-kit/kept-whole.ts) is
// for what a screen draws alone, so a search for "8 x 10" still finds the message, and the name still matches.

import { describe, expect, it } from "vitest";
import { booking, live, payments } from "../../../apps/app/src/content.ts";
import { campaignLinks } from "../../../apps/ops/src/content/campaign-links.ts";
import { stock } from "../../../apps/ops/src/content/stock.ts";

const NB = " ";
const NAMED = "Mane Man Essential 8 x 10 in";

describe("words that leave an app", () => {
  it("keep their plain spaces, a figure and its unit among them", () => {
    const sent = [
      booking.madeToOrder.asking(NAMED),
      booking.madeToOrder.about(NAMED),
      live.aboutToday("Fit in 2 hours"),
      payments.refundOf("Visit on 2 Sep"),
      payments.lateFeeOf("Visit on 2 Sep"),
      campaignLinks.staffNote(3, "Rs. 500"),
      stock.left("Sector 14 store"),
      stock.closed("Sector 14 store"),
      stock.inCity("Sector 14 store", "Gurgaon"),
    ];
    expect(sent.filter((line) => line.includes(NB))).toEqual([]);
  });
});
