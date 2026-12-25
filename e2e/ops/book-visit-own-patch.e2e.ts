// Booking a service of a patch we did not supply (docs/decisions/0406-service-your-own-patch.md) from a client's Visits
// tab, as ./book-visit.e2e.ts books a fitted client's own: the API answered from here, each reply held to its contract.

import { expect, test } from "../support.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { CLIENT, json, RECORD } from "./fixtures.ts";
import { AVAILABILITY, LINK_SENT, openVisits, panel, WINDOWS } from "./book-visit-fixtures.ts";

const BOOK = "POST /api/visits";

// Someone we have not fitted, who wears a patch from elsewhere: the one service offered is theirs, at its own price.
test("books the service of a patch we did not supply, by payment link", async ({ page }) => {
  const own = {
    tier: "own_patch",
    name: "Service, your own hair patch",
    minutes: 60,
    price: { amount_ex_gst: 101_695, amount: 120_000, gst_percent: 18 },
  };
  const { price: _price, ...service } = own;
  const unfitted = { ...RECORD, stage: "lead" as const, next_visit: null };
  const sent: unknown[] = [];
  await openVisits(page, {
    [`GET /api/clients/${CLIENT.id}`]: json(unfitted),
    [AVAILABILITY]: json({ ...WINDOWS, services: [own], service }),
    [BOOK]: async (route) => {
      sent.push(route.request().postDataJSON());
      await json({ ...LINK_SENT, service, price: own.price }, 201)(route);
    },
  });
  const book = opsCopy.clients.visits.book;
  await page.getByRole("button", { name: book.open }).click();
  const booking = panel(page);
  await booking.getByRole("radio", { name: book.kinds.service, exact: true }).check();
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  await expect(booking).toContainText(book.pays.link("Rs. 1,200"));
  await booking.getByRole("button", { name: book.bookAt("Thu 23 Sep", "12:00 pm") }).click();
  await expect(booking.getByRole("status").filter({ hasText: "Rs. 1,200" })).toContainText(own.name);
  expect(sent).toMatchObject([{ client: CLIENT.id, kind: "service", tier: "own_patch" }]);
});
