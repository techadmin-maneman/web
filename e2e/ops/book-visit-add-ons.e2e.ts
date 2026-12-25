// Add-ons ticked onto a visit booked from the console (docs/decisions/0431-add-ons.md): each offered under the kind of
// visit where it has a price and minutes, a tick each, 8 px apart as the kit's list of ticks; those ticked ask the
// times again for the longer visit and add their prices to the link, free where the visit is. Never offered with a demo. The API is answered from here; each reply is held to
// docs/openapi-ops.json.

import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { CLIENT, json, type Call, type OpsReply } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { AVAILABILITY, LINK_SENT, SERVICE_PRICE, WINDOWS, openVisits, panel } from "./book-visit-fixtures.ts";

const BOOK: Call = "POST /api/visits";
const copy = opsCopy.clients.visits.book;

const DYE = { code: "dye", name: "Dye", minutes: 30, price: { amount_ex_gst: 76_190, amount: 80_000, gst_percent: 5 } };
const SCALP = {
  code: "scalp_care",
  name: "Scalp care",
  minutes: 20,
  price: { amount_ex_gst: 47_619, amount: 50_000, gst_percent: 5 },
};

/** The service visit's fortnight, with two add-ons offered; a demo's, with none. */
const withAddOns = (over: Partial<OpsReply<"/api/visits/availability">> = {}) => ({
  ...WINDOWS,
  add_ons: [DYE, SCALP],
  ...over,
});

const DEMO = {
  ...WINDOWS,
  kind: "consultation",
  services: [{ tier: "standard", name: "Demo", minutes: 60, price: { ...SERVICE_PRICE, amount: 0, amount_ex_gst: 0 } }],
  service: { tier: "standard", name: "Demo", minutes: 60 },
  pays: "nothing",
} satisfies OpsReply<"/api/visits/availability">;

test("offers each add-on under a service visit, asks the times again with those ticked, and books them on the link", async ({
  page,
}) => {
  const asked: string[] = [];
  const sent: unknown[] = [];
  await openVisits(page, {
    [AVAILABILITY]: async (route: Route) => {
      asked.push(new URL(route.request().url()).searchParams.get("add_ons") ?? "");
      await json(withAddOns())(route);
    },
    [BOOK]: async (route) => {
      sent.push(route.request().postDataJSON());
      await json({ ...LINK_SENT, price: { ...SERVICE_PRICE, amount: 330_000 } }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const booking = panel(page);
  const dye = booking.getByRole("checkbox", { name: copy.addOn("Dye", "Rs. 800", 30) });
  const scalp = booking.getByRole("checkbox", { name: copy.addOn("Scalp care", "Rs. 500", 20) });
  await expect(booking.getByRole("group", { name: copy.addOns })).toBeVisible();
  await expect(dye).not.toBeChecked();
  await expect(scalp).not.toBeChecked();
  await expect(booking).toContainText(copy.pays.link("Rs. 2,000"));
  // The ticks stand apart as the kit's list of ticks does, never touching.
  const labelOf = (name: string) => booking.locator("label").filter({ has: page.getByRole("checkbox", { name }) });
  const [first, second] = await Promise.all([
    labelOf(copy.addOn("Dye", "Rs. 800", 30)).boundingBox(),
    labelOf(copy.addOn("Scalp care", "Rs. 500", 20)).boundingBox(),
  ]);
  expect((second?.y ?? 0) - ((first?.y ?? 0) + (first?.height ?? 0))).toBeGreaterThanOrEqual(8);

  await dye.check();
  await expect.poll(() => asked).toContain("dye");
  await expect(booking).toContainText(copy.pays.link("Rs. 2,800"));
  await scalp.check();
  await expect.poll(() => asked).toContain("dye,scalp_care");
  await expect(booking).toContainText(copy.pays.link("Rs. 3,300"));
  expect(await axeViolations(page, (axe) => axe.include("dialog"))).toEqual([]);

  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  await booking.getByRole("button", { name: copy.bookAt("Thu 23 Sep", "12:00 pm") }).click();
  await expect(booking.getByRole("status").filter({ hasText: "Payment link sent for Rs. 3,300." })).toBeVisible();
  expect(sent).toEqual([
    {
      client: CLIENT.id,
      kind: "service",
      tier: "standard",
      date: "2027-09-23",
      window: "afternoon",
      starts_at: "2027-09-23T06:30:00.000Z",
      add_ons: ["dye", "scalp_care"],
    },
  ]);
});

test("sends no add-on unticked, says each is free on a credit, and offers none with a demo", async ({ page }) => {
  const sent: unknown[] = [];
  await openVisits(page, {
    [AVAILABILITY]: async (route: Route) => {
      const kind = new URL(route.request().url()).searchParams.get("kind");
      await json(kind === "consultation" ? DEMO : withAddOns({ pays: "credit", credits: 2 }))(route);
    },
    [BOOK]: async (route) => {
      sent.push(route.request().postDataJSON());
      await json({ ...LINK_SENT, pays: "credit", link: null, outcome: "booked", visit_id: null }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const booking = panel(page);
  await expect(booking.getByRole("checkbox", { name: copy.addOn("Scalp care", null, 20) })).toBeVisible();
  const tick = booking.getByRole("checkbox", { name: copy.addOn("Dye", null, 30) });
  await tick.check();
  await tick.uncheck();
  await expect(booking).toContainText(copy.pays.credit(1));

  await booking.getByRole("radio", { name: copy.kinds.consultation, exact: true }).check();
  await expect(booking.getByRole("radio", { name: "12:00 pm", exact: true })).toBeVisible();
  await expect(booking.getByRole("checkbox")).toHaveCount(0);

  await booking.getByRole("radio", { name: copy.kinds.service, exact: true }).check();
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  await booking.getByRole("button", { name: copy.bookAt("Thu 23 Sep", "12:00 pm") }).click();
  await expect(booking.getByRole("status")).toContainText(copy.outcomes.booked);
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toHaveProperty("add_ons");
});
