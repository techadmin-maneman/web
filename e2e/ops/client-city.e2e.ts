// The city a person is in, on their page (docs/decisions/0424-a-city-with-no-pincode.md): found by its name among every
// city of India, ours first, with what choosing one does said before it is saved, and whether they wait for it after.

import type { Page, Route } from "@playwright/test";
import { clientCity as copy } from "../../apps/ops/src/content/client-city.ts";
import { clientEdit } from "../../apps/ops/src/content/client-edit.ts";
import { foundUs } from "../../apps/ops/src/content/found-us.ts";
import { birthYear } from "../../apps/ops/src/content/birth-year.ts";
import { EDITING, FAILED, UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { leads } from "../../apps/ops/src/content/leads.ts";
import { states } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { clientTab, openClient, READ_RECORD, RECORD_PATH } from "./clients-fixtures.ts";
import { answer, CLIENT, fails, json, NEW_RECORD, RECORD, type Answers, type Call, type OpsReply } from "./fixtures.ts";
import { holding } from "./fixtures/whoami.ts";

type City = OpsReply<"/api/clients/{id}/city", "post">;

const SET: Call = `POST ${RECORD_PATH}/city`;
const CITIES: Call = "GET /api/cities/to-find";

const TO_FIND = {
  served: ["Delhi", "Faridabad", "Ghaziabad", "Gurgaon", "Noida"],
  waitlist: [
    { name: "Bengaluru", state: "Karnataka", ours: true },
    { name: "Mumbai", state: "Maharashtra", ours: true },
    { name: "Aurangabad, Bihar", state: "Bihar", ours: false },
    { name: "Dadra and Nagar Haveli", state: "The Dadra and Nagar Haveli and Daman and Diu", ours: false },
    { name: "Jaipur", state: "Rajasthan", ours: false },
    { name: "Jalandhar", state: "Punjab", ours: false },
    { name: "Jodhpur", state: "Rajasthan", ours: false },
  ],
} satisfies OpsReply<"/api/cities/to-find">;

const NOWHERE: City = { ...NEW_RECORD.city, hears_of_launches: true };

const panel = (page: Page) => page.getByRole("region", { name: birthYear.title, exact: true });
const change = (page: Page) => panel(page).getByRole("button", { name: `${EDITING.change} ${copy.label}` });
const dialog = (page: Page) => page.getByRole("dialog", { name: copy.label });
const box = (page: Page) => dialog(page).getByPlaceholder(copy.find);
const option = (page: Page, name: string) => dialog(page).getByRole("option", { name: new RegExp(`^${name}`) });
const save = (page: Page) => dialog(page).getByRole("button", { name: EDITING.save });

/** The API, holding the city sent, as it stands by whether we go there, which the record then reads back. */
function anApi(first: City = NOWHERE) {
  let held = first;
  const sent: unknown[] = [];
  return {
    sent,
    answers: {
      [CITIES]: json(TO_FIND),
      [READ_RECORD]: (route: Route) => json({ ...NEW_RECORD, city: held })(route),
      [SET]: (route: Route) => {
        const { city } = route.request().postDataJSON() as { city: string };
        sent.push({ city });
        held = { ...held, name: city, set: city, on_waitlist: !TO_FIND.served.includes(city) };
        return json(held)(route);
      },
    } satisfies Answers,
  };
}

const open = (page: Page, over: Answers) => openClient(page, `/clients/${CLIENT.id}/timeline`, over);

test("finds any city by its name, says what choosing it does, and puts them on its waitlist", async ({ page }) => {
  const api = anApi();
  await open(page, api.answers);
  await change(page).click();
  // The keyboard is in the box, and nothing typed lists ours alone.
  await expect(box(page)).toBeFocused();
  await expect(dialog(page).getByRole("option")).toHaveCount(7);
  await expect(option(page, "Jaipur")).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  await box(page).fill("ja");
  await expect(dialog(page).getByRole("option")).toHaveText(["JaipurRajasthan", "JalandharPunjab"]);
  // The first is marked as soon as something is typed, and the arrows go on from it.
  await expect(option(page, "Jaipur")).toHaveAttribute("aria-selected", "true");
  await box(page).press("ArrowDown");
  await expect(option(page, "Jalandhar")).toHaveAttribute("aria-selected", "true");
  await box(page).press("ArrowUp");
  await box(page).press("Enter");
  await expect(box(page)).toHaveValue("Jaipur");
  await expect(dialog(page).getByRole("option")).toHaveCount(0);
  await expect(dialog(page)).toContainText(copy.joins("Jaipur", true));
  expect(await axeViolations(page)).toEqual([]);
  expect(api.sent).toEqual([]);

  // Chosen, Enter is the form's.
  await box(page).press("Enter");
  await expect(panel(page)).toContainText("Jaipur");
  await expect(panel(page)).toContainText(`${copy.waits} · ${copy.optedIn}`);
  await expect(change(page)).toBeFocused();
  expect(api.sent).toEqual([{ city: "Jaipur" }]);

  // A city we come to is on no waitlist, and says nothing of one.
  await change(page).click();
  await option(page, "Noida").click();
  await expect(dialog(page)).not.toContainText("waitlist for");
  await save(page).click();
  await expect(panel(page)).toContainText("Noida");
  await expect(panel(page)).not.toContainText(copy.waits);
  expect(await axeViolations(page)).toEqual([]);
});

test("gives a name its room beside its state, which stands beneath where it is long", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, anApi().answers);
    await change(page).click();
    const parts = async (typed: string, name: string, state: string) => {
      await box(page).fill(typed);
      const at = async (words: string) =>
        (await option(page, name).getByText(words, { exact: true }).boundingBox()) ?? {
          x: 0,
          y: 0,
          width: 0,
          height: 0,
        };
      return { name: await at(name), state: await at(state) };
    };
    const short = await parts("jai", "Jaipur", "Rajasthan");
    expect(short.state.x).toBeGreaterThan(short.name.x + 100);
    const long = await parts("dad", "Dadra and Nagar Haveli", "The Dadra and Nagar Haveli and Daman and Diu");
    expect(long.name.width).toBeGreaterThan(120);
    // Beside the name or beneath it, and never over it.
    expect(long.state.y >= long.name.y + long.name.height || long.state.x >= long.name.x + long.name.width).toBe(true);
    // The name is on one line of its own.
    expect(long.name.height).toBeLessThan(short.name.height + 2);
  }
});

test("says before and after that one who has not agreed will not be messaged", async ({ page }) => {
  const api = anApi({ ...NOWHERE, hears_of_launches: false });
  await open(page, api.answers);
  await change(page).click();
  await option(page, "Mumbai").click();
  await expect(dialog(page)).toContainText(copy.joins("Mumbai", false));
  await save(page).click();
  await expect(panel(page)).toContainText(copy.waits);
  const badge = panel(page).getByText(copy.noConsent, { exact: true });
  await expect(badge).toBeVisible();
  // Saved comes and goes beside it, and the panel keeps its height; the badge stands clear of Change's pencil.
  const saved = panel(page).getByText(EDITING.saved, { exact: true });
  await expect(saved).toBeVisible();
  const height = async () => (await panel(page).boundingBox())?.height;
  const beside = await height();
  const [word, pencil] = [await badge.boundingBox(), await change(page).locator("svg").boundingBox()];
  expect((word?.x ?? 0) + (word?.width ?? 0)).toBeLessThan(pencil?.x ?? 0);
  // Beside its words on a desk, not on a line beneath them.
  const words = await panel(page).getByText(copy.waits).boundingBox();
  expect(word?.y ?? Infinity).toBeLessThan((words?.y ?? 0) + (word?.height ?? 0) / 2);
  await expect(saved).toHaveCount(0, { timeout: 10_000 });
  expect(await height()).toBe(beside);
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps Saved clear of what stands beneath the city on a narrow phone, and the row its height", async ({
  page,
}) => {
  // 344 has the room 360 has beside a scroll bar, which this browser does not draw.
  for (const width of [375, 360, 344]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, anApi({ ...NOWHERE, hears_of_launches: false }).answers);
    await change(page).click();
    await option(page, "Mumbai").click();
    await save(page).click();
    const saved = panel(page).getByText(EDITING.saved, { exact: true });
    await expect(saved).toBeVisible();
    const height = async () => (await panel(page).boundingBox())?.height;
    const beside = await height();
    const [word, badge] = [
      await saved.boundingBox(),
      await panel(page).getByText(copy.noConsent, { exact: true }).boundingBox(),
    ];
    const clear =
      (badge?.x ?? 0) + (badge?.width ?? 0) <= (word?.x ?? 0) ||
      (badge?.y ?? 0) >= (word?.y ?? 0) + (word?.height ?? 0);
    expect(clear, `at ${String(width)}`).toBe(true);
    await expect(saved).toHaveCount(0, { timeout: 10_000 });
    expect(await height(), `at ${String(width)}`).toBe(beside);
  }
});

test("keeps the row of one who will hear its height as Saved comes and goes, down to the narrowest phone", async ({
  page,
}) => {
  for (const width of [375, 360, 344, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, anApi().answers);
    await change(page).click();
    await option(page, "Mumbai").click();
    await save(page).click();
    const saved = panel(page).getByText(EDITING.saved, { exact: true });
    await expect(saved).toBeVisible();
    const height = async () => (await panel(page).boundingBox())?.height;
    const beside = await height();
    const [word, line] = [await saved.boundingBox(), await panel(page).getByText(copy.waits).boundingBox()];
    const clear =
      (line?.x ?? 0) + (line?.width ?? 0) <= (word?.x ?? 0) || (line?.y ?? 0) >= (word?.y ?? 0) + (word?.height ?? 0);
    expect(clear, `at ${String(width)}`).toBe(true);
    await expect(saved).toHaveCount(0, { timeout: 10_000 });
    expect(await height(), `at ${String(width)}`).toBe(beside);
  }
});

test("says someone waits there already, by a pincode, and never that they join", async ({ page }) => {
  await open(page, anApi({ ...NOWHERE, name: "Mumbai", waits_by_pincode_in: ["Mumbai"] }).answers);
  await expect(panel(page).getByText(copy.waits, { exact: true })).toBeVisible();
  await change(page).click();
  await option(page, "Mumbai").click();
  await expect(dialog(page)).toContainText(copy.alreadyWaits("Mumbai"));
  await expect(dialog(page)).not.toContainText(copy.joins("Mumbai", true));
});

test("takes the keyboard back to the box from its own name", async ({ page }) => {
  await open(page, anApi().answers);
  await change(page).click();
  await save(page).focus();
  await dialog(page).getByText(copy.label, { exact: true }).click();
  await expect(box(page)).toBeFocused();
});

test("never saves a name typed and not chosen, nor the city they were in for it", async ({ page }) => {
  const api = anApi({ ...NOWHERE, name: "Mumbai", set: "Mumbai", on_waitlist: true });
  await open(page, api.answers);
  await change(page).click();
  await box(page).fill("Jai");
  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(copy.errors.city);
  // The box is marked, and read out with why.
  await expect(box(page)).toHaveAttribute("aria-invalid", "true");
  await expect(box(page)).toHaveAccessibleDescription(copy.errors.city);
  await option(page, "Jaipur").click();
  // Typed in again, what was chosen is chosen no more.
  await box(page).fill("Jaipu");
  await expect(dialog(page)).not.toContainText(copy.joins("Jaipur", true));
  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(copy.errors.city);
  await box(page).fill("Atlantis");
  await expect(dialog(page)).toContainText(copy.none);
  expect(api.sent).toEqual([]);
});

test("puts someone already said to be in a city on its waitlist, and sends nothing that would change nothing", async ({
  page,
}) => {
  const api = anApi({ ...NOWHERE, name: "Mumbai", set: "Mumbai" });
  await open(page, api.answers);
  await expect(panel(page)).not.toContainText(copy.waits);
  const again = async (does: string) => {
    await change(page).click();
    await option(page, "Mumbai").click();
    await expect(dialog(page)).toContainText(does);
    await save(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(panel(page)).toContainText(`${copy.waits} · ${copy.optedIn}`);
  };
  // Not on it yet, and then on it.
  await again(copy.joins("Mumbai", true));
  await again(copy.alreadyWaits("Mumbai"));
  expect(api.sent).toEqual([{ city: "Mumbai" }]);
});

test("keeps the box open where the save was refused or its answer never came", async ({ page }) => {
  let cut = false;
  await open(page, {
    ...anApi().answers,
    [SET]: (route: Route) => (cut ? route.abort("connectionreset") : fails(500, "internal_error")(route)),
  });
  await change(page).click();
  await option(page, "Delhi").click();
  for (const words of [FAILED, UNCONFIRMED]) {
    await save(page).click();
    await expect(dialog(page).getByRole("alert")).toHaveText(words);
    await expect(box(page)).toHaveValue("Delhi");
    cut = true;
  }
});

test("offers to try again where the cities did not come", async ({ page }) => {
  let down = true;
  await open(page, {
    ...anApi().answers,
    [CITIES]: (route: Route) => (down ? fails(500, "internal_error") : json(TO_FIND))(route),
  });
  await change(page).click();
  const again = dialog(page).getByRole("button", { name: states.retry });
  await expect(again).toBeVisible();
  down = false;
  await again.click();
  await expect(box(page)).toBeFocused();
});

test("only reads where their address says it, or for whoever may not change it", async ({ page }) => {
  await open(page, { [READ_RECORD]: json(RECORD) });
  await expect(panel(page)).toContainText("Gurgaon");
  await expect(panel(page)).toContainText(copy.byAddress);
  await expect(change(page)).toHaveCount(0);

  const elsewhere = { ...NEW_RECORD, city: { ...NOWHERE, set: "elsewhere" } };
  await open(page, { "GET /api/whoami": holding("finance"), [READ_RECORD]: json(elsewhere) });
  await expect(panel(page)).toContainText(copy.elsewhere);
  await expect(change(page)).toHaveCount(0);
});

test("is asked in one place: not on Follow-up, nor in Edit client", async ({ page }) => {
  await open(page, anApi().answers);
  await page.getByRole("button", { name: clientEdit.open, exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel(clientEdit.name.label)).toBeVisible();
  await expect(page.getByRole("dialog").getByText(copy.label, { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await clientTab(page, leads.page.title).click();
  const followUp = page.getByRole("region", { name: leads.page.title });
  await expect(followUp).toBeVisible();
  await expect(followUp.getByText(copy.label, { exact: true })).toHaveCount(0);
});

test("finds any city in India for a lead from a call, as on their page, and sends only the one chosen", async ({
  page,
}) => {
  const sent: unknown[] = [];
  await answer(page, {
    [CITIES]: json(TO_FIND),
    "POST /api/leads/call": (route: Route) => {
      sent.push(route.request().postDataJSON());
      return json({ person_id: CLIENT.id, known: false })(route);
    },
  });
  await page.goto("/clients");
  await page.getByRole("button", { name: foundUs.call.open }).click();
  const form = page.getByRole("dialog", { name: foundUs.call.open });
  const city = form.getByPlaceholder(copy.find);
  const saveLead = form.getByRole("button", { name: foundUs.call.save });
  const cities = form.getByRole("listbox", { name: copy.find }).getByRole("option");
  // Among the form's boxes it keeps out of the way: no keyboard, and no cities until it is used.
  await expect(city).toBeVisible();
  await expect(city).not.toBeFocused();
  await expect(cities).toHaveCount(0);
  await form.getByLabel(foundUs.call.name).fill("Vikram Rao");
  await form.getByLabel(foundUs.call.mobile).fill("9811113333");
  await form.getByLabel(foundUs.call.channel).selectOption("society");
  await city.fill("ja");
  await expect(cities).toHaveText(["JaipurRajasthan", "JalandharPunjab"]);
  // A name typed and not chosen is asked for, never sent.
  await expect(form).toContainText(copy.errors.city);
  expect(await axeViolations(page)).toEqual([]);
  await saveLead.click();
  await expect(city).toBeFocused();
  expect(sent).toEqual([]);
  await cities.filter({ hasText: /^Jaipur/ }).click();
  await expect(city).toHaveValue("Jaipur");
  await expect(form).toContainText(copy.joins("Jaipur", null));
  await saveLead.click();
  await expect(form).toHaveCount(0);
  expect(sent).toEqual([{ name: "Vikram Rao", mobile: "9811113333", channel: "society", city: "Jaipur" }]);
});
