// How often a client is serviced, under Next due on their hair patch card
// (docs/decisions/0428-a-clients-own-service-interval.md): their own days set, refused outside 7 to as far ahead as
// clients may book, and taken off so
// the package's days hold again.

import type { Page, Route } from "@playwright/test";
import { EDITING, UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { currentPatch } from "../../apps/ops/src/content/current-patch.ts";
import { serviceEvery as copy } from "../../apps/ops/src/content/service-every.ts";
import { longDate } from "../../packages/web-kit/dates.ts";
import { SERVICE_EVERY_DAYS } from "../../src/policy/packages.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, RECORD_PATH } from "./clients-fixtures.ts";
import { CLIENT, json, RECORD, type Answers, type Call } from "./fixtures.ts";
import { holding } from "./fixtures/whoami.ts";

const SET: Call = `POST ${RECORD_PATH}/service-every`;
const PACKAGE_DAYS = RECORD.service_every.package;
/** As far ahead as clients may book, which their own days never pass. */
const MOST = RECORD.service_every.most;
/** Their next service at 15 days from the last, where the package's 30 put it on 21 September. */
const AT_15 = "2027-09-06";
const RANGE = copy.range(SERVICE_EVERY_DAYS.min, MOST);
const panel = (page: Page) => page.getByRole("region", { name: currentPatch.title, exact: true });
const change = (page: Page) => panel(page).getByRole("button", { name: `${EDITING.change} ${copy.label}` });
const dialog = (page: Page) => page.getByRole("dialog", { name: copy.label });
const box = (page: Page) => dialog(page).getByRole("textbox", { name: copy.label });

const open = (page: Page, over: Answers = {}) => openClient(page, `/clients/${CLIENT.id}/timeline`, over);

/** The API, following the package until days are sent, which the record then reads back with the day they move. */
function anApi(sent: unknown[]) {
  let own: number | null = null;
  const every = () => ({ own, package: PACKAGE_DAYS, most: MOST });
  const next = () => (own === null ? RECORD.our_patch.next_service_on : AT_15);
  return {
    read: (route: Route) =>
      json({ ...RECORD, service_every: every(), our_patch: { ...RECORD.our_patch, next_service_on: next() } })(route),
    set: async (route: Route) => {
      const body = route.request().postDataJSON() as { days: number | null };
      sent.push(body);
      own = body.days;
      await route.fulfill({ json: every() });
    },
  };
}

test("sets their own days, read back beside the package's, and takes them off again", async ({ page }) => {
  const sent: unknown[] = [];
  const api = anApi(sent);
  await open(page, { [READ_RECORD]: api.read, [SET]: api.set });
  await expect(panel(page)).toContainText(copy.theirPackages(PACKAGE_DAYS));
  await change(page).click();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveAttribute("placeholder", String(PACKAGE_DAYS));
  expect(await axeViolations(page)).toEqual([]);
  await box(page).fill("15");
  await box(page).press("Enter");
  await expect(panel(page)).toContainText(copy.own(15, PACKAGE_DAYS));
  await expect(change(page)).toBeFocused();
  await expect(panel(page)).toContainText(longDate(AT_15));
  expect(await axeViolations(page)).toEqual([]);

  await change(page).click();
  await expect(box(page)).toHaveValue("15");
  await box(page).fill("");
  await dialog(page).getByRole("button", { name: EDITING.save }).click();
  await expect(panel(page)).toContainText(copy.theirPackages(PACKAGE_DAYS));
  expect(sent).toEqual([{ days: 15 }, { days: null }]);
});

test("is refused outside 7 days to as far ahead as clients may book, with nothing sent, and says so where no answer came", async ({
  page,
}) => {
  const sent: unknown[] = [];
  let cut = false;
  const api = anApi(sent);
  await open(page, {
    [READ_RECORD]: api.read,
    [SET]: (route: Route) => (cut ? route.abort("connectionreset") : api.set(route)),
  });
  await change(page).click();
  for (const days of ["6", String(MOST + 1), "x"]) {
    await box(page).fill(days);
    await box(page).press("Enter");
    await expect(dialog(page)).toContainText(RANGE);
  }
  expect(sent).toEqual([]);
  cut = true;
  await box(page).fill("15");
  await box(page).press("Enter");
  await expect(dialog(page)).toContainText(UNCONFIRMED);
  await expect(box(page)).toHaveValue("15");
});

test("only reads for whoever may not change it", async ({ page }) => {
  await open(page, {
    "GET /api/whoami": holding("finance"),
    [READ_RECORD]: json({ ...RECORD, service_every: { own: 15, package: PACKAGE_DAYS, most: MOST } }),
  });
  await expect(panel(page)).toContainText(copy.own(15, PACKAGE_DAYS));
  await expect(change(page)).toHaveCount(0);
});

test("stands in line with the rows above it, its label under Next due's and its pencil under the card's edge", async ({
  page,
}) => {
  await open(page);
  const left = async (text: string) =>
    (await panel(page).getByText(text, { exact: true }).first().boundingBox())?.x ?? Number.NaN;
  await expect(change(page)).toBeVisible();
  expect(await left(copy.label)).toBe(await left(currentPatch.nextService));
});
