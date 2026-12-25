// A refusal in the console names every rule that what was typed can break, and what a form still needs is said beside it: a
// shorter line that a refused value already meets leaves nobody a way on. And a message only queued is not said to be sent.

import { describe, expect, it } from "vitest";
import { neighbourhoodsAllowed } from "../../../../apps/ops/src/areas/rules.ts";
import { areas } from "../../../../apps/ops/src/content/areas.ts";
import { deletions } from "../../../../apps/ops/src/content/decisions.ts";
import { dispatch } from "../../../../apps/ops/src/content/dispatch.ts";
import { noShows } from "../../../../apps/ops/src/content/no-shows.ts";
import { partnerCommission } from "../../../../apps/ops/src/content/partner-commission.ts";
import { stockLabels } from "../../../../apps/ops/src/content/stock-labels.ts";
import { stock } from "../../../../apps/ops/src/content/stock.ts";
import { tasks } from "../../../../apps/ops/src/content/tasks.ts";
import { tools } from "../../../../apps/ops/src/content/tools.ts";
import { plain } from "../../front-ends/plain-text.ts";

describe("a refusal says the rule that was broken", () => {
  it("of an area’s other names: a letter or a digit comes first", () => {
    expect(neighbourhoodsAllowed(["(Old) Market"])).toBe(false);
    expect(plain(areas.served.badNeighbourhoods("122001"))).toContain("a letter or digit first");
  });

  it("of a UTR: whole, as the bank shows it, as a short one is letters and digits too", () => {
    expect(tasks.upi.errors.invalid_request).toContain("as the bank shows it");
  });

  it("of a payout’s reference: which one, as an empty box holds nothing wrong", () => {
    expect(partnerCommission.errors.reference).toContain("The payout’s reference");
  });

  it("of a deletion with money held: Payments shows when it is refunded, as no refund may have begun", () => {
    expect(deletions.queue.errors.payment_held).toContain("Payments shows it refunded");
  });

  it("of pincodes added to a city: the city, one being chosen already", () => {
    expect(areas.directory.errors.invalid_request).toBe("Check the city.");
  });

  it.each([
    ["a file’s quantity", stock.upload.whys.quantity],
    ["the labels to print", stockLabels.wholeCopies(50)],
    ["the tools to add", tools.countUpTo(500)],
  ])("of %s: a whole number", (_, line) => {
    expect(plain(line)).toMatch(/whole number/);
  });
});

describe("a message that is queued is on its way, not sent", () => {
  it.each([
    [0, "Live."],
    [1, "Live. 1 message on its way."],
    [2, "Live. 2 messages on their way."],
  ])("of a launch with %i to tell", (alerts, line) => {
    expect(plain(areas.launch.done(alerts))).toBe(line);
  });

  it("of an account kept, whose client is told why", () => {
    expect(deletions.queue.done.reject).toContain("on its way");
  });
});

describe("what a form still needs is said beside it", () => {
  it("of a disputed charge: its note is required", () => {
    expect(noShows.dispute.reason.label).toContain("required");
  });

  it("of a move onto a closed day: it needs a reason", () => {
    expect(plain(dispatch.move.blackout("Sat 20 Sep"))).toContain("Give a reason.");
  });
});
