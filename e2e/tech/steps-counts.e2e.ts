// The counts of a visit on the shared stepper (packages/ui/Stepper.tsx): what a key held, or a figure typed, comes to.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { steps, visit } from "../../apps/tech/src/content.ts";
import { card, CONSUMABLES, JOB_ID, todayInIndia } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { startedThrough, stepAction, throughTheTasks, writesTo } from "./steps-fixtures.ts";

const copy = steps.consumables;

test("a measure typed goes on to its next five, and is sent as counted", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}/consumables`);
  const figure = page.getByRole("button", { name: copy.type("Solvent") });
  await figure.click();
  await page.getByLabel(copy.type("Solvent")).fill("47");
  await page.getByLabel(copy.type("Solvent")).press("Enter");
  await expect(figure).toHaveText("47");
  await page.getByRole("button", { name: copy.more("Solvent", 5, "ml") }).click();
  await expect(figure).toHaveText("50");
  await stepAction(page).click();
  await expect
    .poll(() => writesTo(fake, "consumables").at(-1)?.body)
    .toMatchObject({ items: expect.arrayContaining([{ code: "solvent", quantity: 50 }]) });
});

test("a key held stops at none, and keeps the focus", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}/consumables`);
  const figure = page.getByRole("button", { name: copy.type("Solvent") });
  const less = page.getByRole("button", { name: copy.less("Solvent", 5, "ml") });
  await figure.click();
  await page.getByLabel(copy.type("Solvent")).fill("20");
  await page.getByLabel(copy.type("Solvent")).press("Enter");
  await less.hover();
  await page.mouse.down();
  await expect(figure).toHaveText("0");
  await expect(less).toHaveAttribute("aria-disabled", "true");
  await page.mouse.up();
  await expect(figure).toHaveText("0");
  await expect(less).toBeFocused();
  // The reason it now owes is asked in a card of its own, under the head any card has.
  await expect(page.getByRole("heading", { name: copy.whyShort })).toHaveCSS("font-size", "17px");
});

/** The consumables step as a technician comes back to it, from the visit's plan. */
async function openedAgain(page: Page): Promise<void> {
  await page.goto(`/jobs/${JOB_ID}/consumables`);
  await expect(stepAction(page)).toBeVisible();
}

const tape = (page: Page) => page.getByRole("button", { name: copy.type("Tape strips") });
const solvent = (page: Page) => page.getByRole("button", { name: copy.type("Solvent") });
const glue = (page: Page) => page.getByRole("button", { name: copy.type("Bonding glue") });
const oneMore = (page: Page) => page.getByRole("button", { name: copy.more("Tape strips", 1, "strip") }).click();

test("counts opened again are the ones sent, and looking at them sends nothing", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await openedAgain(page);
  for (let more = 0; more < 3; more += 1) await oneMore(page);
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "consumables")).toHaveLength(1);

  await openedAgain(page);
  await expect(tape(page)).toHaveText("7");
  await expect(solvent(page)).toHaveText("10");
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  // Changed for real, it goes; the look before it sent nothing.
  await openedAgain(page);
  await oneMore(page);
  await stepAction(page).click();
  await expect
    .poll(() => writesTo(fake, "consumables").map((write) => write.body))
    .toMatchObject([
      { items: [{ code: "tape_strips", quantity: 7 }, { code: "solvent" }] },
      { items: [{ code: "tape_strips", quantity: 8 }, { code: "solvent" }] },
    ]);
});

test("counts changed with no signal follow the first, once", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await openedAgain(page);
  fake.online = false;
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  for (const count of ["5", "6"]) {
    await openedAgain(page);
    await oneMore(page);
    await expect(tape(page)).toHaveText(count);
    await stepAction(page).click();
    await expect(page).not.toHaveURL(/consumables$/);
  }
  fake.online = true;
  await page.reload();
  // A send whose answer the reload cut off goes again under its own event ID, which the API takes once.
  const taken = () => new Map(writesTo(fake, "consumables").map((write) => [write.eventId, write.body]));
  await expect
    .poll(() => [...taken().values()])
    .toMatchObject([
      { items: [{ code: "tape_strips", quantity: 4 }, { code: "solvent" }] },
      { items: [{ code: "tape_strips", quantity: 6 }, { code: "solvent" }] },
    ]);
});

test("counts sent from another phone are looked at with nothing sent", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables");
  await openedAgain(page);
  await expect(tape(page)).toHaveText("4");
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  expect(writesTo(fake, "consumables")).toEqual([]);
});

test("an item is added at one by one tap, which takes the focus to it; the cross adds nothing", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await openedAgain(page);
  const add = page.getByRole("button", { name: copy.add });
  const sheet = page.getByRole("dialog", { name: copy.add });
  expect((await add.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await add.click();
  await expect(sheet.getByRole("listitem")).toHaveCount(2);
  await sheet.getByRole("button", { name: steps.addOns.dismiss }).click();
  await expect(sheet).toHaveCount(0);
  await expect(glue(page)).toHaveCount(0);

  await add.click();
  await sheet.getByRole("button", { name: copy.addOne("Bonding glue") }).click();
  await expect(sheet).toHaveCount(0);
  await expect(glue(page)).toHaveText("1");
  await expect(glue(page)).toBeFocused();
  await add.click();
  await sheet.getByRole("button", { name: copy.addOne("Shampoo sachet") }).click();
  // Nothing is left to add.
  await expect(add).toHaveCount(0);
});

/** The job's card, its consumables as ops have them now. */
async function offering(page: Page, fake: Fake): Promise<{ consumables: typeof CONSUMABLES }> {
  const ops = { consumables: CONSUMABLES };
  await page.route(`**/api/tech/jobs/${JOB_ID}`, (route) =>
    route.fulfill({ json: { ...card(todayInIndia(), fake.progress), consumables: ops.consumables } }),
  );
  return ops;
}

const WITHOUT_GLUE = CONSUMABLES.filter((each) => each.code !== "bonding_glue");

/** Glue put on the list, as one more item used. */
async function addGlue(page: Page): Promise<void> {
  await page.getByRole("button", { name: copy.add }).click();
  await page.getByRole("button", { name: copy.addOne("Bonding glue") }).click();
}

/** Counts with glue are refused, as by an API that no longer has it; what was, one after another. */
async function glueRefused(page: Page, fake: Fake, fields: readonly string[]): Promise<unknown[]> {
  const refused: unknown[] = [];
  await page.route(`**/api/tech/jobs/${JOB_ID}/consumables`, (route) => {
    const body = route.request().postData() ?? "";
    if (!fake.online || !body.includes("bonding_glue")) return route.fallback();
    refused.push(body);
    const error = { code: "invalid_request", request_id: "test", fields };
    return route.fulfill({ status: 400, json: { error } });
  });
  return refused;
}

/** Signal comes back with the step open: what waited goes, and the card is read again. */
async function backOnline(page: Page, fake: Fake): Promise<void> {
  fake.online = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
}

/** What the last counts sent say, by code. */
const lastSent = (fake: Fake) => {
  const { items } = writesTo(fake, "consumables").at(-1)?.body as { items: { code: string; quantity: number }[] };
  return Object.fromEntries(items.map((item) => [item.code, item.quantity]));
};

test("a count typed stands as the card is read again and expects none of the item", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  const ops = await offering(page, fake);
  ops.consumables = CONSUMABLES.map((each) => (each.code === "bonding_glue" ? { ...each, expected: 1 } : each));
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await throughTheTasks(page);
  fake.online = false;
  await stepAction(page).click();
  await page.getByRole("button", { name: copy.more("Bonding glue", 5, "ml") }).click();
  await expect(glue(page)).toHaveText("5");

  ops.consumables = CONSUMABLES.map((each) => (each.code === "tape_strips" ? { ...each, in_kit: 3 } : each));
  await backOnline(page, fake);
  await expect(page.getByText(copy.inKit(3, "strip"))).toBeVisible();
  await expect(glue(page)).toHaveText("5");
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "consumables")).toHaveLength(1);
  expect(lastSent(fake)).toEqual({ tape_strips: 4, solvent: 10, bonding_glue: 5 });
});

for (const [typed, sent] of [
  [2, { bonding_glue: 2 }],
  [0, {}],
] as const) {
  test(`a count sent before and typed again as ${String(typed)} goes so, its item retired meanwhile`, async ({
    page,
  }) => {
    const fake = await fakeTech(page);
    startedThrough(fake, "before_photos", "checklist");
    const ops = await offering(page, fake);
    await openedAgain(page);
    await addGlue(page);
    fake.online = false;
    await stepAction(page).click();
    await expect(page).not.toHaveURL(/consumables$/);
    await openedAgain(page);
    await glue(page).click();
    await page.getByLabel(copy.type("Bonding glue")).fill(String(typed));
    await page.getByLabel(copy.type("Bonding glue")).press("Enter");

    ops.consumables = WITHOUT_GLUE;
    await backOnline(page, fake);
    await expect(glue(page)).toHaveCount(0);
    await stepAction(page).click();
    await expect.poll(() => writesTo(fake, "consumables")).toHaveLength(2);
    expect(lastSent(fake)).toEqual({ tape_strips: 4, solvent: 10, ...sent });
  });
}

test("counts refused for a deleted item with the step open go on without it at the next press", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  const ops = await offering(page, fake);
  // An API that names no item.
  const refused = await glueRefused(page, fake, ["items"]);
  await openedAgain(page);
  await addGlue(page);
  fake.online = false;
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  await openedAgain(page);
  await expect(glue(page)).toHaveText("1");

  ops.consumables = WITHOUT_GLUE;
  await backOnline(page, fake);
  await expect(page.getByText(visit.refused)).toBeVisible();
  await expect(glue(page)).toHaveCount(0);
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "consumables")).toHaveLength(1);
  expect(lastSent(fake)).toEqual({ tape_strips: 4, solvent: 10 });
  expect(refused).toHaveLength(1);
});

test("an item ops deleted since is left out once the counts are refused for it, and the visit goes on", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  const ops = await offering(page, fake);
  const refused = await glueRefused(page, fake, ["items", "items.bonding_glue"]);
  await openedAgain(page);
  await addGlue(page);
  ops.consumables = WITHOUT_GLUE;
  await stepAction(page).click();
  await expect.poll(() => refused).toHaveLength(1);

  await openedAgain(page);
  await expect(page.getByText(visit.refused)).toBeVisible();
  await expect(tape(page)).toHaveText("4");
  await expect(glue(page)).toHaveCount(0);
  await stepAction(page).click();
  await expect
    .poll(() => writesTo(fake, "consumables").map((write) => write.body))
    .toEqual([
      {
        items: [
          { code: "tape_strips", quantity: 4 },
          { code: "solvent", quantity: 10 },
        ],
      },
    ]);
  expect(refused).toHaveLength(1);
});

test("an item expected since the reason was given asks for it again, and the same one is sent", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  const ops = await offering(page, fake);
  const reason = page
    .getByRole("button", { name: copy.shortReasons.ran_out })
    .or(page.getByRole("radio", { name: copy.shortReasons.ran_out }));
  await openedAgain(page);
  await page.getByRole("button", { name: copy.less("Tape strips", 1, "strip") }).click();
  await reason.click();
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "consumables")).toHaveLength(1);

  // Nothing more is expected: the reason stands, and Next sends nothing.
  await openedAgain(page);
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  expect(writesTo(fake, "consumables")).toHaveLength(1);

  ops.consumables = CONSUMABLES.map((each) => (each.code === "bonding_glue" ? { ...each, expected: 5 } : each));
  await openedAgain(page);
  await expect(glue(page)).toHaveText("0");
  await stepAction(page).click();
  await expect(page).toHaveURL(/consumables$/);
  await reason.click();
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "consumables")).toHaveLength(2);
  const [first, second] = writesTo(fake, "consumables").map((write) => write.body);
  expect(second).toEqual(first);
});
