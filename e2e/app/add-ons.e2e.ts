// The add-ons the technician added at the visit under way, as Home asks the client to agree to each, then to pay by its
// own link (docs/decisions/0431-add-ons.md), copied from a changed demo's (./own-patch.e2e.ts). Home's answer is altered
// on its way, as no route adds one from outside; what is agreed to, and when it is asked, is
// test/worker/booking/add-ons-agreed.test.ts's.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { onTheDay } from "./on-the-day.ts";
import * as appCopy from "../../apps/app/src/content.ts";

const copy = appCopy.home.addOns;
const line = appCopy.home.ownPatch;
const AGREE = "**/api/me/add-ons/*/*/agree*";
const LINK = "https://rzp.io/i/dye";

type Payment = "to_pay" | "no_link" | "paid" | "free" | null;
interface Standing {
  readonly agreed: boolean;
  readonly payment?: Payment;
  readonly price?: number;
}

/** Home on a visit under way with dye and scalp care added, each as `standing` says it each time Home is read. */
async function withAddOns(page: Page, standing: () => { dye: Standing; scalp: Standing }) {
  const visit = await onTheDay(page, (booked) => ({ ...booked, type: "service", stage: "in_progress", step: null }));
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const askedOf = (
    code: string,
    name: string,
    minutes: number,
    { agreed, payment = null, price = 80000 }: Standing,
  ) => ({
    ...{ appointment_id: visit.id, code, name, minutes, price, agreed },
    ...{ payment: agreed ? payment : null, url: agreed && payment === "to_pay" ? `${LINK}-${code}` : null },
  });
  await page.route("**/api/me", (route) => {
    const { dye, scalp } = standing();
    const asked = [askedOf("dye", "Dye", 30, dye), askedOf("scalp_care", "Scalp care", 20, scalp)];
    return route.fulfill({ json: { ...me, own_patch: null, add_ons_asked: asked } });
  });
  await page.reload();
  await expect(page.getByRole("region", { name: appCopy.live.today })).toContainText(appCopy.live.inProgress);
  return visit;
}

const card = (page: Page, name: string) => page.getByRole("region", { name });
const agree = (page: Page, name: string) => card(page, name).getByRole("button", { name: line.agree });
const payLink = (page: Page, name: string) => card(page, name).getByRole("link", { name: line.pay("Rs. 800") });

test("each add-on is agreed to at its length and price beneath the visit, then paid by its own link", async ({
  page,
}) => {
  let dye: Standing = { agreed: false };
  const scalp: Standing = { agreed: false };
  const sent: string[] = [];
  const visit = await withAddOns(page, () => ({ dye, scalp }));
  await expect(card(page, "Dye")).toContainText(copy.now(30, "Rs. 800"));
  await expect(card(page, "Scalp care")).toContainText(copy.now(20, "Rs. 800"));
  await expect(page.getByRole("button", { name: line.agree })).toHaveCount(2);
  // Beneath the visit, which goes on meanwhile.
  const [today, first] = await Promise.all([
    page.getByRole("region", { name: appCopy.live.today }).boundingBox(),
    card(page, "Dye").boundingBox(),
  ]);
  expect(first?.y ?? 0).toBeGreaterThan((today?.y ?? 0) + (today?.height ?? 0) - 1);
  expect(await axeViolations(page)).toEqual([]);

  // One that does not go through says so on its own card alone, and leaves its price to agree to.
  await page.route(AGREE, (route) => route.abort());
  await agree(page, "Dye").click();
  await expect(card(page, "Dye").getByRole("alert")).toHaveText(line.failed);
  await expect(card(page, "Scalp care").getByRole("alert")).toHaveCount(0);
  await expect(card(page, "Dye")).toContainText(copy.now(30, "Rs. 800"));

  // With no signal the screen's own line says so, and a tap that failed is not said beside it.
  await page.context().setOffline(true);
  await expect(card(page, "Dye").getByRole("alert")).toHaveCount(0);
  await expect(agree(page, "Dye")).toBeDisabled();
  await page.context().setOffline(false);
  await expect(agree(page, "Dye")).toBeEnabled();

  await page.unroute(AGREE);
  await page.route(AGREE, (route) => {
    const url = new URL(route.request().url());
    sent.push(`${url.pathname}?${url.searchParams.toString()}`);
    dye = { agreed: true, payment: "to_pay" };
    return route.fulfill({ status: 204 });
  });
  await agree(page, "Dye").dblclick();
  await expect(card(page, "Dye")).toContainText(copy.sent);
  await expect(payLink(page, "Dye")).toHaveAttribute("href", `${LINK}-dye`);
  await expect(payLink(page, "Dye")).toHaveAttribute("target", "_blank");
  await expect(agree(page, "Dye")).toHaveCount(0);
  // The other still waits for its own yes.
  await expect(agree(page, "Scalp care")).toBeVisible();
  expect(sent).toEqual([`/api/me/add-ons/${visit.id}/dye/agree?price=80000`]);
  expect(await axeViolations(page)).toEqual([]);

  dye = { agreed: true, payment: "paid" };
  await page.reload();
  await expect(card(page, "Dye")).toContainText(copy.paid);
  await expect(payLink(page, "Dye")).toHaveCount(0);
});

test("one card's yes on its way holds up no other, and one refused reads Home again at the price asked now", async ({
  page,
}) => {
  let dye: Standing = { agreed: false };
  let scalp: Standing = { agreed: false };
  await withAddOns(page, () => ({ dye, scalp }));
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(AGREE, async (route) => {
    if (route.request().url().includes("/scalp_care/")) {
      // The technician changed it meanwhile: no longer waiting at the price the card showed.
      scalp = { agreed: false, price: 90000 };
      return route.fulfill({ status: 404, json: { error: { code: "not_found", request_id: "test", fields: [] } } });
    }
    await held;
    dye = { agreed: true, payment: "to_pay" };
    return route.fulfill({ status: 204 });
  });
  await agree(page, "Dye").click();
  await expect(agree(page, "Dye")).toHaveAttribute("aria-busy", "true");
  await expect(agree(page, "Scalp care")).not.toHaveAttribute("aria-busy", "true");
  // Home read again after the refusal is held, to see the card while it is on its way.
  let arrived: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => {
    arrived = resolve;
  });
  let reread: () => void = () => undefined;
  const reading = new Promise<void>((resolve) => {
    reread = resolve;
  });
  await page.route(
    "**/api/me",
    async (route) => {
      arrived();
      await reading;
      await route.fallback();
    },
    { times: 1 },
  );
  await agree(page, "Scalp care").click();
  await asked;
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
  // Nothing said until Home is read again: never "Try again" before the price it changed to.
  await expect(agree(page, "Scalp care")).toHaveAttribute("aria-busy", "true");
  await expect(card(page, "Scalp care").getByRole("alert")).toHaveCount(0);
  reread();
  await expect(card(page, "Scalp care")).toContainText(copy.now(20, "Rs. 900"));
  await expect(card(page, "Scalp care").getByRole("alert")).toHaveText(copy.repriced);
  letGo();
  await expect(card(page, "Dye")).toContainText(copy.sent);
  await expect(agree(page, "Scalp care")).toBeEnabled();
});

test("an add-on agreed to goes at once, and says nothing of paying until Home is read again", async ({ page }) => {
  await withAddOns(page, () => ({ dye: { agreed: false }, scalp: { agreed: false } }));
  await page.route(AGREE, (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/me", (route) => route.abort());
  await agree(page, "Dye").click();
  await expect(card(page, "Dye")).toHaveCount(0);
  await expect(agree(page, "Scalp care")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("an add-on with no link yet says we settle it; a free one asks and charges nothing", async ({ page }) => {
  let scalp: Standing = { agreed: false, price: 0 };
  await withAddOns(page, () => ({ dye: { agreed: true, payment: "no_link" }, scalp }));
  await expect(card(page, "Dye")).toContainText(line.noLink("Rs. 800"));
  await expect(payLink(page, "Dye")).toHaveCount(0);
  await expect(card(page, "Scalp care")).toContainText(copy.nowFree(20));
  await expect(card(page, "Scalp care")).not.toContainText("Rs.");

  await page.route(AGREE, (route) => {
    scalp = { agreed: true, payment: "free", price: 0 };
    return route.fulfill({ status: 204 });
  });
  await agree(page, "Scalp care").click();
  await expect(card(page, "Scalp care")).toContainText(copy.free);
  await expect(card(page, "Scalp care").getByRole("link")).toHaveCount(0);
});

test("Home asks nothing where no add-on waits", async ({ page }) => {
  await onTheDay(page, (booked) => ({ ...booked, type: "service", stage: "in_progress", step: null }));
  await expect(page.getByRole("region", { name: appCopy.live.today })).toContainText(appCopy.live.inProgress);
  await expect(page.getByRole("button", { name: line.agree })).toHaveCount(0);
});
