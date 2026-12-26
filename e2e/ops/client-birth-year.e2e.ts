// The year a person was born, on their page (docs/decisions/0422-one-profile-one-timeline.md): beside their tabs with the
// age it makes them, and set, put right or taken off where it reads.

import type { Page, Route } from "@playwright/test";
import { birthYear as copy } from "../../apps/ops/src/content/birth-year.ts";
import { EDITING, UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { FIRST_BIRTH_YEAR, lastBirthYear } from "../../src/policy/birth-year.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, RECORD_PATH } from "./clients-fixtures.ts";
import { CLIENT, json, RECORD, type Answers, type Call } from "./fixtures.ts";
import { holding } from "./fixtures/whoami.ts";

const SET: Call = `POST ${RECORD_PATH}/birth-year`;
const THIS_YEAR = 2026;
const RANGE = copy.range(FIRST_BIRTH_YEAR, lastBirthYear(THIS_YEAR));
const panel = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const change = (page: Page) => panel(page).getByRole("button", { name: `${EDITING.change} ${copy.label}` });
const dialog = (page: Page) => page.getByRole("dialog", { name: copy.label });
const box = (page: Page) => dialog(page).getByRole("textbox", { name: copy.label });

const open = (page: Page, over: Answers = {}) => openClient(page, `/clients/${CLIENT.id}/timeline`, over);

/** The API, holding no year until one is sent, which the record then reads back. */
function anApi(sent: unknown[]) {
  let held: number | null = null;
  return {
    read: (route: Route) => json({ ...RECORD, birth_year: held })(route),
    set: async (route: Route) => {
      const body = route.request().postDataJSON() as { birth_year: number | null };
      sent.push(body);
      held = body.birth_year;
      await route.fulfill({ json: body });
    },
  };
}

test("is set with the age it makes them, and taken off again", async ({ page }) => {
  const sent: unknown[] = [];
  const api = anApi(sent);
  await open(page, { [READ_RECORD]: api.read, [SET]: api.set });
  await expect(panel(page)).not.toContainText("years old");
  await change(page).click();
  await expect(box(page)).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
  await box(page).fill("1984");
  await box(page).press("Enter");
  await expect(panel(page)).toContainText(copy.withAge(1984, THIS_YEAR - 1984));
  await expect(change(page)).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);

  await change(page).click();
  await expect(box(page)).toHaveValue("1984");
  await box(page).fill("");
  await dialog(page).getByRole("button", { name: EDITING.save }).click();
  await expect(panel(page)).not.toContainText("years old");
  expect(sent).toEqual([{ birth_year: 1984 }, { birth_year: null }]);
});

test("is refused outside the years we take, with nothing sent, and says so where no answer came", async ({ page }) => {
  const sent: unknown[] = [];
  let cut = false;
  const api = anApi(sent);
  await open(page, {
    [READ_RECORD]: api.read,
    [SET]: (route: Route) => (cut ? route.abort("connectionreset") : api.set(route)),
  });
  await change(page).click();
  for (const year of ["1939", String(THIS_YEAR - 17), "84"]) {
    await box(page).fill(year);
    await box(page).press("Enter");
    await expect(dialog(page)).toContainText(RANGE);
  }
  // The refusal has its mark, which the narrow column leaves out, and stands as far beneath its box as any other.
  const refusal = dialog(page).getByRole("alert");
  await expect(refusal.locator("svg")).toBeVisible();
  const under = await refusal.boundingBox();
  // The edge drawn is that of what holds the figure and its unit.
  const typed = await box(page).locator("../..").boundingBox();
  expect((under?.y ?? 0) - (typed?.y ?? 0) - (typed?.height ?? 0)).toBeCloseTo(6, 0);
  expect(sent).toEqual([]);
  cut = true;
  await box(page).fill("1984");
  await box(page).press("Enter");
  await expect(dialog(page)).toContainText(UNCONFIRMED);
  await expect(box(page)).toHaveValue("1984");
});

test("only reads for whoever may not change it", async ({ page }) => {
  await open(page, { "GET /api/whoami": holding("finance") });
  await expect(panel(page)).toContainText(copy.withAge(1984, THIS_YEAR - 1984));
  await expect(change(page)).toHaveCount(0);
});
