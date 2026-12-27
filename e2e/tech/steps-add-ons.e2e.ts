// Add-ons added on the day (docs/decisions/0431-add-ons.md), as a demo is changed into a service: one row under All
// steps opens the list of those the visit may take, then a sheet with what the chosen one takes and costs; those on
// the visit say where each stands, with Resend while a link is out and Remove, asked once.

import type { Page } from "@playwright/test";
import { closeOut, steps } from "../../apps/tech/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { SECOND_TAPS, tapTwice } from "../tap-twice.ts";
import { addedOf, DYE, fakeAddOns, SCALP, type Added, type AddOns, type Offered } from "./fake-add-ons.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import { errorColour, startedThrough } from "./steps-fixtures.ts";

const copy = steps.addOns;
const facts = steps.serviceInstead;

async function onThePlan(
  page: Page,
  offered: Offered[],
  added: Added[] = [],
  over: Partial<Fake> = {},
): Promise<{ fake: Fake; state: AddOns }> {
  const fake = await fakeTech(page);
  Object.assign(fake, over);
  const state = await fakeAddOns(page, fake, offered, added);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/plan`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return { fake, state };
}

const addRow = (page: Page) => page.getByRole("button", { name: new RegExp(`^${copy.add}`) });
const listOf = (page: Page) => page.getByRole("dialog", { name: copy.add });
const sheetOf = (page: Page, offer: Offered) => page.getByRole("dialog", { name: copy.addOne(offer.name) });
const sureOf = (page: Page) => page.getByRole("alertdialog").or(page.getByRole("dialog", { name: /off the visit\?$/ }));
const written = (fake: Fake, method: string) => fake.writes.filter((write) => write.path.startsWith(`${method} `));

test("one row lists what the visit may take, and its sheet says the time, the price and the kit", async ({ page }) => {
  const { fake } = await onThePlan(page, [DYE, SCALP]);
  await expect(addRow(page)).toContainText("Dye, Scalp treatment");
  await addRow(page).click();
  const list = listOf(page);
  await expect(list).toContainText(copy.offerLine(facts.inclGst("Rs. 800"), 30, 2));
  await expect(list).toContainText(copy.offerLine(facts.inclGst("Rs. 500"), 20, 3));
  expect(await axeViolations(page)).toEqual([]);

  await list.getByRole("button", { name: /^Scalp treatment/ }).click();
  const sheet = sheetOf(page, SCALP);
  await expect(sheet).toContainText("20 min, done by");
  await expect(sheet).toContainText(facts.inclGst("Rs. 500"));
  await expect(sheet).toContainText(facts.byLink);
  await expect(sheet).toContainText(`${copy.inKit}3`);
  await expect(sheet.getByText(copy.late(null))).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  await sheet.getByRole("button", { name: copy.addOne(SCALP.name) }).click();
  await expect(sheet).toHaveCount(0);
  expect(written(fake, "POST").map((write) => write.body)).toEqual([{ code: SCALP.code }]);
  await expect(page.getByText(copy.addedLine(facts.inclGst("Rs. 500"), copy.waiting))).toBeVisible();
  await expect(addRow(page)).toContainText("Dye");
  await expect(addRow(page)).not.toContainText("Scalp treatment");
  // The sheet gives the keyboard back to the row it came from, still there for Dye.
  await expect(addRow(page)).toBeFocused();
});

test("a second tap on a row of the list does not add it", async ({ page }) => {
  const { fake } = await onThePlan(page, [DYE, SCALP]);
  const sheet = sheetOf(page, SCALP);
  for (const after of SECOND_TAPS) {
    await addRow(page).click();
    await page.waitForTimeout(600);
    await tapTwice(page, listOf(page).getByRole("button", { name: /^Scalp treatment/ }), after);
    await page.waitForTimeout(600);
    expect(written(fake, "POST")).toEqual([]);
    await sheet.getByRole("button", { name: copy.dismiss, exact: true }).click();
    await expect(sheet).toHaveCount(0);
  }
});

test("says when it runs into the next visit, when the kit has none, and a free visit's price", async ({ page }) => {
  // The next visit at 11:30 am in India.
  await onThePlan(page, [{ ...DYE, late: true, next_at: "2026-11-12T06:00:00.000Z", in_kit: 0, price: 0 }]);
  await addRow(page).click();
  await listOf(page).getByRole("button", { name: /^Dye/ }).click();
  const sheet = sheetOf(page, DYE);
  await expect(sheet.getByText(copy.late("11:30 am"))).toBeVisible();
  await expect(sheet).toContainText(`${copy.inKit}${copy.noneInKit}`);
  await expect(sheet).toContainText(copy.free);
  await expect(sheet.getByText(facts.payment, { exact: true })).toHaveCount(0);
  // None in the kit does not stop it being added.
  await expect(sheet.getByRole("button", { name: copy.addOne(DYE.name) })).toBeEnabled();
});

test("one no longer offered says so, and the list is read again", async ({ page }) => {
  const { state } = await onThePlan(page, [DYE]);
  state.refused = "not_found";
  await addRow(page).click();
  await listOf(page).getByRole("button", { name: /^Dye/ }).click();
  await sheetOf(page, DYE)
    .getByRole("button", { name: copy.addOne(DYE.name) })
    .click();
  await expect(sheetOf(page, DYE)).toContainText(copy.failed.not_offered);
  // The list read again offers it no more, and the keyboard goes to the screen's heading, its row being gone.
  await page.keyboard.press("Escape");
  await expect(addRow(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("those on the visit say where each stands, with Resend while a link is out", async ({ page }) => {
  const paid: Added = {
    ...addedOf(DYE),
    agreed: true,
    link: { url: "https://rzp.io/rzp/dye1", sent: true, paid: true },
  };
  const out: Added = {
    ...addedOf(SCALP),
    agreed: true,
    link: { url: "https://rzp.io/rzp/scalp1", sent: true, paid: false },
  };
  const { fake } = await onThePlan(page, [], [paid, out]);
  await expect(page.getByText(copy.addedLine(facts.inclGst("Rs. 800"), copy.paid))).toBeVisible();
  await expect(page.getByText(copy.addedLine(facts.inclGst("Rs. 500"), copy.notPaid))).toBeVisible();
  await expect(addRow(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.resendOne(DYE.name) })).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("button", { name: copy.resendOne(SCALP.name) }).click();
  await expect(page.getByRole("status").filter({ hasText: closeOut.payment.said.resent })).toBeVisible();
  expect(written(fake, "POST").map((write) => write.path)).toEqual([
    `POST /api/tech/jobs/${JOB_ID}/add-ons/${SCALP.code}/payment-link/resend`,
  ]);
});

test("a link that did not go looks like an error, until one does", async ({ page }) => {
  const link = { url: "https://rzp.io/rzp/scalp1", sent: true, paid: false };
  const { state } = await onThePlan(page, [], [{ ...addedOf(SCALP), agreed: true, link }]);
  const said = page.getByRole("status").filter({ hasText: /./ });
  state.resent = "not_texted";
  await page.getByRole("button", { name: copy.resendOne(SCALP.name) }).click();
  await expect(said).toHaveText(closeOut.payment.said.not_texted);
  await expect(said).toHaveCSS("color", await errorColour(said));

  state.resent = "resent";
  await page.getByRole("button", { name: copy.resendOne(SCALP.name) }).click();
  await expect(said).toHaveText(closeOut.payment.said.resent);
  await expect(said).not.toHaveCSS("color", await errorColour(said));
});

test('keeps each row\'s words clear of Resend and Remove at 360 and 390, at 130% text, and "not paid" and "incl. GST" each on one line', async ({
  page,
}) => {
  const waiting: Added = { ...addedOf(DYE), price: 150_000 };
  const out: Added = {
    ...addedOf(SCALP),
    price: 150_000,
    agreed: true,
    link: { url: "https://rzp.io/rzp/scalp1", sent: true, paid: false },
  };
  await onThePlan(page, [], [waiting, out]);
  await expect(page.getByText(copy.waiting, { exact: false })).toBeVisible();
  for (const width of [360, 390]) {
    for (const zoom of ["1", "1.3"]) {
      await page.setViewportSize({ width, height: 844 });
      // The app's policy refuses a style tag; the property set from script is drawn as zoom draws larger text.
      await page.evaluate((size) => {
        document.documentElement.style.setProperty("zoom", size);
      }, zoom);
      for (const [at, addOn] of [waiting, out].entries()) {
        const said = `${addOn.name} at ${String(width)} px, zoom ${zoom}`;
        const remove = page.getByRole("button", { name: copy.removeOne(addOn.name) });
        // The row's whole line, its price and where it stands: each row's line holds the price.
        const line = page.getByText(facts.inclGst("Rs. 1,500"), { exact: false }).nth(at);
        // The words' own right edge, as drawn: a box would not show words running out of it.
        const drawn = await line.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { right, bottom } = range.getBoundingClientRect();
          return { right, bottom };
        });
        // Clear of the first button beside them, Resend where the link is out, else Remove, or with both beneath them.
        const resend = page.getByRole("button", { name: copy.resendOne(addOn.name) });
        const boxes = [await remove.boundingBox(), (await resend.count()) > 0 ? await resend.boundingBox() : null];
        const buttons = boxes.filter((box) => box !== null);
        expect(buttons.length, said).toBeGreaterThan(0);
        const beneath = buttons.every((box) => box.y >= drawn.bottom);
        const left = beneath ? Infinity : Math.min(...buttons.map((box) => box.x));
        expect(drawn.right, said).toBeLessThanOrEqual(Math.min(left, width));
        // "incl. GST" on one line: "incl." never ends a line on its own.
        const gstLines = await line.evaluate((element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const at = node.textContent?.indexOf("incl.") ?? -1;
            if (at < 0) continue;
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + "incl. GST".length);
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
          }
          return 0;
        });
        expect(gstLines, said).toBe(1);
      }
      const notPaid = page.getByText(copy.notPaid, { exact: true });
      const lines = await notPaid.evaluate((element) => element.getClientRects().length);
      expect(lines, `"${copy.notPaid}" at ${String(width)} px, zoom ${zoom}`).toBe(1);
    }
  }
});

test("Remove asks once, saying what goes back, and Keep it sends nothing", async ({ page }) => {
  const paid: Added = {
    ...addedOf(DYE),
    agreed: true,
    link: { url: "https://rzp.io/rzp/dye1", sent: true, paid: true },
  };
  const { fake } = await onThePlan(page, [SCALP], [paid]);
  await page.getByRole("button", { name: copy.removeOne(DYE.name) }).click();
  await expect(sureOf(page)).toContainText(copy.sure.title(DYE.name));
  await expect(sureOf(page)).toContainText(copy.sure.paid("Rs. 800"));
  expect(await axeViolations(page)).toEqual([]);
  await sureOf(page).getByRole("button", { name: copy.sure.no }).click();
  await expect(sureOf(page)).toHaveCount(0);
  expect(written(fake, "DELETE")).toEqual([]);

  // Held on its way, so what the row says while it goes can be seen.
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(`**/api/tech/jobs/${JOB_ID}/add-ons/${DYE.code}`, async (route) => {
    await held;
    await route.fallback();
  });
  await page.getByRole("button", { name: copy.removeOne(DYE.name) }).click();
  await sureOf(page).getByRole("button", { name: copy.sure.yes }).click();
  // The question waits for its answer, and No with it.
  const removing = sureOf(page).locator("[aria-busy=true]");
  await expect(removing).toContainText(copy.removing);
  await expect(sureOf(page).getByRole("button", { name: copy.sure.no })).toBeDisabled();
  letGo();
  await expect(sureOf(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: copy.takenOff(DYE.name) })).toBeVisible();
  await expect(page.getByRole("button", { name: copy.removeOne(DYE.name) })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  expect(written(fake, "DELETE").map((write) => write.path)).toEqual([
    `DELETE /api/tech/jobs/${JOB_ID}/add-ons/${DYE.code}`,
  ]);
});

test("the close shows them too", async ({ page }) => {
  await onThePlan(page, [], [addedOf(DYE)]);
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await expect(page.getByText(copy.addedLine(facts.inclGst("Rs. 800"), copy.waiting))).toBeVisible();
});

test("a demo asks for none", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/add-ons")) asked.push(request.url());
  });
  await onThePlan(page, [DYE], [], { type: "consultation" });
  await expect(page.getByRole("list", { name: steps.addOns.label })).toHaveCount(0);
  await expect(addRow(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});
