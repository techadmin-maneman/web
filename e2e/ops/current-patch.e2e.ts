// The patch a client wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): recorded and changed from
// the first card at the right of their page until we have fitted them, and Care's call four weeks before it ends, on
// Tasks.

import type { Page } from "@playwright/test";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, RECORD_PATH } from "./clients-fixtures.ts";
import { changedBy, CLIENT, fails, json, RECORD, type Answers, type Call, type OpsReply } from "./fixtures.ts";
import { NEW_RECORD } from "./fixtures/clients.ts";
import { allBut } from "./fixtures/whoami.ts";
import { CLOSABLE, detail, open, row } from "./tasks-fixtures.ts";

const copy = clients.currentPatch;
const SAVE = `POST ${RECORD_PATH}/current-patch` as const satisfies Call;

type Current = NonNullable<OpsReply<"/api/clients/{id}/current-patch", "post">>;
const WORN: Current = {
  patch: { kind: "french_lace", fitted_month: "2027-09", ends_month: "2028-03" },
  calls_stopped: false,
  call_on: "2028-02-02",
  months_worn: NEW_RECORD.current_patch.months_worn,
};

const card = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog", { name: copy.title });
const change = (page: Page) => card(page).getByRole("button", { name: copy.change, exact: true });
const save = (page: Page) => drawer(page).getByRole("button", { name: copy.save, exact: true });

/** The record of a client we have not fitted, whatever they are recorded to wear. */
const wearing = (current: Current | null) => ({ ...NEW_RECORD, current_patch: current });

const openWearing = (page: Page, current: Current | null, over: Answers = {}) =>
  openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(wearing(current)), ...over });

/** Their page, where a save leaves them wearing `after`, the reads that follow it included. */
async function openToSave(page: Page, before: Current | null, after: Current): Promise<void> {
  const record = changedBy(wearing(before), wearing(after), json(after));
  await openWearing(page, before, { [READ_RECORD]: record.read, [SAVE]: record.write });
}

test("is recorded from its card, the month it ends worked out, and says when Care call", async ({ page }) => {
  await openToSave(page, NEW_RECORD.current_patch, WORN);
  await expect(card(page)).toContainText(copy.none);
  await change(page).click();
  // Nothing is picked for them, and a type alone has no months where none is worn.
  await expect(save(page)).toBeDisabled();
  await drawer(page).getByLabel(copy.kind).selectOption("none");
  await expect(drawer(page).getByLabel(copy.fitted)).toHaveCount(0);
  await drawer(page).getByLabel(copy.kind).selectOption("french_lace");
  await drawer(page).getByLabel(copy.fitted).fill("2027-09");
  await expect(drawer(page).getByLabel(copy.ends)).toHaveValue("2028-03");
  expect(await axeViolations(page)).toEqual([]);
  // Another type is worn another length.
  await drawer(page).getByLabel(copy.kind).selectOption("skin");
  await expect(drawer(page).getByLabel(copy.ends)).toHaveValue("2028-01");
  await drawer(page).getByLabel(copy.kind).selectOption("french_lace");
  const sent = page.waitForRequest((request) => request.url().endsWith("/current-patch"));
  await save(page).click();

  await expect(drawer(page)).toHaveCount(0);
  expect((await sent).postDataJSON()).toEqual({ ...WORN.patch, calls_stopped: false });
  await expect(page.getByText(copy.saved)).toBeVisible();
  await expect(change(page)).toBeFocused();
  for (const line of [
    `${copy.kind}French lace`,
    `${copy.fitted}Sep 2027`,
    `${copy.ends}Mar 2028`,
    `${copy.call}2 Feb 2028`,
  ])
    await expect(card(page)).toContainText(line);
  expect(await axeViolations(page)).toEqual([]);
});

test("stops the calls for someone who asks, and says so in the day's place", async ({ page }) => {
  await openToSave(page, WORN, { ...WORN, calls_stopped: true, call_on: null });
  await change(page).click();
  await expect(drawer(page).getByLabel(copy.ends)).toHaveValue("2028-03");
  await drawer(page).getByRole("checkbox", { name: copy.stop }).check();
  await save(page).click();
  await expect(card(page)).toContainText(`${copy.call}${copy.stopped}`);
  await expect(card(page)).not.toContainText("2 Feb 2028");
});

test("says beside its box what could not be saved, and keeps what was picked", async ({ page }) => {
  await openWearing(page, WORN, { [SAVE]: fails(400, "invalid_request", ["ends_month"]) });
  await change(page).click();
  await drawer(page).getByLabel(copy.ends).fill("2027-01");
  await save(page).click();
  await expect(drawer(page).getByRole("alert")).toHaveText(copy.errors.ends_month);
  await expect(drawer(page).getByLabel(copy.ends)).toHaveAccessibleDescription(copy.errors.ends_month);
  await expect(drawer(page).getByLabel(copy.ends)).toHaveValue("2027-01");
  expect(await axeViolations(page)).toEqual([]);
});

test("is read and not changed by someone who may only look", async ({ page }) => {
  await openWearing(page, WORN, { "GET /api/whoami": allBut((call) => call.endsWith("/current-patch")) });
  await expect(card(page)).toContainText("2 Feb 2028");
  await expect(change(page)).toHaveCount(0);
});

test("is not on the page of a client we have fitted", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json({ ...RECORD, current_patch: null }) });
  await expect(page.getByRole("region", { name: clients.glance.title })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("comes up on Tasks to be called about, and closes with what came of it", async ({ page }) => {
  const DEV = { id: "22000000-0000-4000-8000-000000000021", name: "Dev Malhotra", mobile: "+919810000021" };
  let closed: unknown = null;
  await open(
    page,
    {
      overdue: 0,
      truncated: false,
      low_stock_places: 0,
      lapsed: 0,
      staff: [],
      groups: [
        {
          group: "patch_ending",
          count: 1,
          ...CLOSABLE,
          tasks: [
            {
              id: "96000000-0000-4000-8000-000000000021",
              person: DEV,
              facts: { group: "patch_ending", kind: "french_lace", ends_month: "2027-10" },
              detail: "french_lace 2027-10",
              since: "2027-09-21T18:30:00.000Z",
              due: "2027-09-23T18:30:00.000Z",
              owner: null,
            },
          ],
        },
      ],
    },
    undefined,
    {
      "POST /api/tasks/{group}/{id}/close": (route) => {
        closed = { path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() as unknown };
        return route.fulfill({ status: 204 });
      },
    },
  );
  const call = row(page, DEV.name);
  await expect(call).toContainText(tasks.groups.patch_ending);
  await expect(call).toContainText("French lace, ends Oct 2027");
  // The row's one action is the call itself.
  const dial = { name: clients.callLabel(DEV.name, "+91 98100 00021"), exact: true };
  await expect(call.getByRole("link", dial)).toHaveAttribute("href", `tel:${DEV.mobile}`);
  expect(await axeViolations(page)).toEqual([]);
  const task = await detail(page, DEV.name);
  await expect(task.getByRole("link", dial)).toHaveAttribute("href", `tel:${DEV.mobile}`);
  expect(await axeViolations(page)).toEqual([]);
  await task.getByRole("button", { name: tasks.close.patchEnding.open }).click();
  await page.getByLabel(tasks.close.patchEnding.label).fill("Consultation booked for Saturday.");
  await page.getByRole("button", { name: tasks.close.confirm, exact: true }).click();
  await expect
    .poll(() => closed)
    .toMatchObject({
      path: "/api/tasks/patch_ending/96000000-0000-4000-8000-000000000021/close",
      body: { reason: "Consultation booked for Saturday." },
    });
});
