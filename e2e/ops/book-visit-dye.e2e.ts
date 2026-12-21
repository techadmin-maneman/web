// Dye ticked onto a visit booked from the console (docs/decisions/0428-dye.md): offered under the kind of visit where
// it has a price and minutes, it asks the times again for the longer visit, adds its price to the link, and is free
// where the visit is. Never offered with a demo. The API is answered from here; each reply is held to
// docs/openapi-ops.json.

import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { CLIENT, json, type Call, type OpsReply } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { AVAILABILITY, LINK_SENT, SERVICE_PRICE, WINDOWS, openVisits, panel } from "./book-visit-fixtures.ts";

const BOOK: Call = "POST /api/visits";
const copy = opsCopy.clients.visits.book;

const DYE = { minutes: 30, price: { amount_ex_gst: 76_190, amount: 80_000, gst_percent: 5 } };

/** The service visit's fortnight, with dye offered; a demo's, with none. */
const withDye = (over: Partial<OpsReply<"/api/visits/availability">> = {}) => ({ ...WINDOWS, dye: DYE, ...over });

const DEMO = {
  ...WINDOWS,
  kind: "consultation",
  services: [{ tier: "standard", name: "Demo", minutes: 60, price: { ...SERVICE_PRICE, amount: 0, amount_ex_gst: 0 } }],
  service: { tier: "standard", name: "Demo", minutes: 60 },
  pays: "nothing",
} satisfies OpsReply<"/api/visits/availability">;

test("offers dye under a service visit, asks the times again with it, and books it with its price on the link", async ({
  page,
}) => {
  const asked: string[] = [];
  const sent: unknown[] = [];
  await openVisits(page, {
    [AVAILABILITY]: async (route: Route) => {
      asked.push(new URL(route.request().url()).searchParams.get("dye") ?? "");
      await json(withDye())(route);
    },
    [BOOK]: async (route) => {
      sent.push(route.request().postDataJSON());
      await json({ ...LINK_SENT, price: { ...SERVICE_PRICE, amount: 280_000 } }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const booking = panel(page);
  const tick = booking.getByRole("checkbox", { name: copy.dye("Rs. 800", 30) });
  await expect(tick).not.toBeChecked();
  await expect(booking).toContainText(copy.pays.link("Rs. 2,000"));

  await tick.check();
  await expect.poll(() => asked).toContain("true");
  await expect(booking).toContainText(copy.pays.link("Rs. 2,800"));
  expect(await axeViolations(page, (axe) => axe.include("dialog"))).toEqual([]);

  await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
  await booking.getByRole("button", { name: copy.bookAt("Thu 23 Sep", "12 pm") }).click();
  await expect(booking.getByRole("status").filter({ hasText: "Payment link sent for Rs. 2,800." })).toBeVisible();
  expect(sent).toEqual([
    {
      client: CLIENT.id,
      kind: "service",
      tier: "standard",
      date: "2027-09-23",
      window: "afternoon",
      starts_at: "2027-09-23T06:30:00.000Z",
      dye: true,
    },
  ]);
});

test("sends no dye unticked, says it is free on a credit, and offers none with a demo", async ({ page }) => {
  const sent: unknown[] = [];
  await openVisits(page, {
    [AVAILABILITY]: async (route: Route) => {
      const kind = new URL(route.request().url()).searchParams.get("kind");
      await json(kind === "consultation" ? DEMO : withDye({ pays: "credit", credits: 2 }))(route);
    },
    [BOOK]: async (route) => {
      sent.push(route.request().postDataJSON());
      await json({ ...LINK_SENT, pays: "credit", link: null, outcome: "booked", visit_id: null }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const booking = panel(page);
  const tick = booking.getByRole("checkbox", { name: copy.dye(null, 30) });
  await tick.check();
  await tick.uncheck();
  await expect(booking).toContainText(copy.pays.credit(1));

  await booking.getByRole("radio", { name: copy.kinds.consultation, exact: true }).check();
  await expect(booking.getByRole("radio", { name: "12 pm", exact: true })).toBeVisible();
  await expect(booking.getByRole("checkbox")).toHaveCount(0);

  await booking.getByRole("radio", { name: copy.kinds.service, exact: true }).check();
  await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
  await booking.getByRole("button", { name: copy.bookAt("Thu 23 Sep", "12 pm") }).click();
  await expect(booking.getByRole("status")).toContainText(copy.outcomes.booked);
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toHaveProperty("dye");
});
