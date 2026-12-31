// Marking a pincode live from the Waitlist, telling those who wait in one
// already live, and adding one the service area does not hold first
// (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).
// e2e/ops/waitlist.e2e.ts holds the queue itself; this holds the panel.

import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import {
  ADDED,
  answer,
  AREAS,
  fails,
  json,
  LAUNCHED,
  PREVIEW,
  UNHELD,
  type Answers,
  type Call,
  type OpsReply,
} from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import * as areasCopy from "../../apps/ops/src/content/areas.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { DISMISS } from "../../packages/ui/words.ts";

const BANDRA = "/api/pincodes/400050/launch";
const SECTOR_65 = "/api/pincodes/122018/launch";
const LAUNCH_BANDRA: Call = `POST ${BANDRA}`;
const LAUNCH_SECTOR_65: Call = `POST ${SECTOR_65}`;
const MG_ROAD = "/api/pincodes/560001/launch";
const LAUNCH_MG_ROAD: Call = `POST ${MG_ROAD}`;

/** Answers a launch route with `preview` while confirm is false, and `launched` once it is true. */
const launchRoute = (preview: object, launched: object) => (route: Route) => {
  const body = route.request().postDataJSON() as { confirm: boolean };
  return json(body.confirm ? launched : preview)(route);
};

async function open(page: Page, routes: Answers, areas: OpsReply<"/api/waitlist"> = AREAS) {
  await answer(page, { "GET /api/waitlist": json(areas), ...routes });
  await page.goto("/waitlist");
  await expect(page.getByRole("heading", { level: 1, name: opsCopy.shell.sections.waitlist })).toBeVisible();
}

// The panel opened 1,632 px down a 900 px window, and focus stayed put.
test("opens over the list however long it is, on Cancel", async ({ page }) => {
  const many = Array.from({ length: 40 }, (_, index) => ({
    pincode: String(400100 + index),
    area: "Cumballa",
    city: "Mumbai",
    place: "Mumbai",
    served: false,
    launched_at: null,
    waiting: 64,
    oldest: "2027-03-19T06:00:00.000Z",
    referred: 12,
    alerts: 41,
  }));
  await open(page, { [LAUNCH_BANDRA]: launchRoute(PREVIEW, LAUNCHED) }, { ...AREAS, areas: [...many, ...AREAS.areas] });
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
  await expect(panel.getByRole("button", { name: DISMISS.cancel })).toBeFocused();
  await expect(panel).toBeInViewport();
});

// The panel sent today's date only, and had no field for the day a technician starts.
test("takes the day a technician started coming, and sends it only when ops chose one", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-02-10T06:00:00.000Z"));
  await open(page, { [LAUNCH_BANDRA]: launchRoute(PREVIEW, LAUNCHED) });
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
  await panel.getByLabel(areasCopy.waitlist.date).fill("2027-02-01");
  await panel.getByLabel(areasCopy.waitlist.date).press("Tab");

  // The preview was the first call; the next is the launch.
  const sent = page.waitForRequest((request) => request.url().endsWith(BANDRA) && request.method() === "POST");
  await panel.getByRole("button", { name: "Send to 84" }).click();
  expect((await sent).postDataJSON()).toEqual({ confirm: true, launch_on: "2027-02-01" });
});

// A launch dated to a later day served the pincode at once, and its alerts went.
test("sends no launch dated to a day still to come", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-02-10T06:00:00.000Z"));
  await open(page, { [LAUNCH_BANDRA]: launchRoute(PREVIEW, LAUNCHED) });
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST") sent += 1;
  });
  await panel.getByLabel(areasCopy.waitlist.date).fill("2027-02-20");
  await panel.getByLabel(areasCopy.waitlist.date).press("Tab");
  await panel.getByRole("button", { name: "Send to 84" }).click();
  await expect(panel.getByLabel(areasCopy.waitlist.date)).toBeFocused();
  await expect(panel.getByLabel(areasCopy.waitlist.date)).toHaveAttribute("aria-invalid", "true");
  expect(sent).toBe(0);
});

// Mumbai went live weeks before anyone there could fit.
test("says a city is not ready to go live, and where an Admin launches it anyway", async ({ page }) => {
  await open(page, {
    [LAUNCH_BANDRA]: (route) =>
      (route.request().postDataJSON() as { confirm: boolean }).confirm
        ? json({ error: { code: "not_ready", request_id: "test" } }, 409)(route)
        : json(PREVIEW)(route),
  });
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
  await panel.getByRole("button", { name: "Send to 84" }).click();
  await expect(panel.getByRole("alert")).toHaveText(areasCopy.areas.launch.errors.not_ready);
});

// "Send to 0" only marked the pincode live, and "The 1 who did not opt in are".
test("says what the press does when nobody asked to be told, in words that agree", async ({ page }) => {
  const quiet = { pincode: "400050", waiting: 1, in_city: 0, alerts: 0, launched: false, city_off: false };
  await open(page, { [LAUNCH_BANDRA]: launchRoute(quiet, { ...quiet, launched: true }) });
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
  await expect(panel).toContainText("No one will be messaged");
  await expect(panel).toContainText(areasCopy.areas.launch.note(1));
  await panel.getByRole("button", { name: "Mark live" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Live." })).toHaveText("Live.");
});

// A pincode served from Settings showed "Live" with its waitlist untold and no way to tell them.
test("tells those still waiting in a pincode already live", async ({ page }) => {
  const left = { pincode: "122018", waiting: 4, in_city: 0, alerts: 2, launched: false, city_off: false };
  await open(page, { [LAUNCH_SECTOR_65]: launchRoute(left, { ...left, launched: true }) });
  await page.getByRole("button", { name: "Tell those waiting in 122018, Sector 65" }).click();
  const panel = page.getByRole("dialog", { name: "Tell those waiting in 122018" });
  await expect(panel).toContainText("Messages 2 people");
  await expect(panel.getByLabel(areasCopy.waitlist.date)).toHaveCount(0);
  await panel.getByRole("button", { name: "Send to 2" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Live. 2 messages on their way." })).toHaveText(
    "Live. 2 messages on their way.",
  );
});

test("offers nothing to send where everyone in a live pincode has been told", async ({ page }) => {
  const told = { pincode: "122018", waiting: 4, in_city: 0, alerts: 0, launched: false, city_off: false };
  await open(page, { [LAUNCH_SECTOR_65]: launchRoute(told, told) });
  await page.getByRole("button", { name: "Tell those waiting in 122018, Sector 65" }).click();
  const panel = page.getByRole("dialog", { name: "Tell those waiting in 122018" });
  await expect(panel).toContainText("No one will be messaged");
  await expect(panel.getByRole("button", { name: /^Send|^Mark/ })).toHaveCount(0);
});

// The message named the area by its post office, with no way to a better name.
test("says where the message’s name for the area comes from, and leads there", async ({ page }) => {
  await open(page, { [LAUNCH_BANDRA]: launchRoute(PREVIEW, LAUNCHED) });
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  await page.getByRole("link", { name: areasCopy.waitlist.rename }).click();
  await expect(page).toHaveURL(/\/settings\/areas$/);
});

// A launch keeps to the caller's cities, while the service area is set nationally: Growth Manage in one city is not led
// to a page it cannot change.
test("leads to the area’s name only those whose access reaches Service area", async ({ page }) => {
  const growthInMumbai = json({
    signed_in_as: "growth@maneman.in",
    sign_out: "/cdn-cgi/access/logout",
    staff: {
      enforced: true,
      listed: true,
      roles: rolesOf([{ department: "growth", level: "manage", geography: "city", place: "Mumbai" }]),
      may_call: ["GET /api/health", "GET /api/whoami", "GET /api/waitlist", "POST /api/pincodes/{pin}/launch"],
    },
    cities: [],
    every_city: true,
  });
  await open(page, { "GET /api/whoami": growthInMumbai, [LAUNCH_BANDRA]: launchRoute(PREVIEW, LAUNCHED) });
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
  await expect(panel.getByRole("link", { name: areasCopy.waitlist.rename })).toHaveCount(0);
});

// Every pincode on staging's waitlist was outside the service area, so
// "Mark live" answered "We have no such pincode", and no screen could add one.
test("adds a pincode the service area does not hold, then marks it live", async ({ page }) => {
  const preview = { pincode: "560001", waiting: 3, in_city: 0, alerts: 2, launched: false, city_off: false };
  await open(
    page,
    {
      "POST /api/pincodes": json(ADDED, 201),
      [LAUNCH_MG_ROAD]: launchRoute(preview, { ...preview, launched: true }),
    },
    { ...AREAS, areas: [...AREAS.areas, UNHELD] },
  );
  const row = page.getByRole("row").filter({ hasText: "560001" });
  await expect(row).toContainText(areasCopy.waitlist.notHeld);
  await row.getByRole("button", { name: "Add 560001, then mark live" }).click();

  const adding = page.getByRole("dialog", { name: "Add 560001" });
  await expect(adding).toBeVisible();
  // Closed, it gives the keyboard back to the row that opened it.
  await page.keyboard.press("Escape");
  await expect(adding).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Add 560001, then mark live" })).toBeFocused();
  await row.getByRole("button", { name: "Add 560001, then mark live" }).click();
  await adding.getByRole("button", { name: areasCopy.areas.add.add }).click();
  await expect(adding.getByLabel(areasCopy.areas.add.area)).toBeFocused();
  await expect(adding.getByLabel(areasCopy.areas.add.city)).toHaveAttribute("aria-invalid", "true");
  await adding.getByLabel(areasCopy.areas.add.area).fill("MG Road");
  await adding.getByLabel(areasCopy.areas.add.city).selectOption("Bengaluru");
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/pincodes") && request.method() === "POST");
  await adding.getByRole("button", { name: areasCopy.areas.add.add }).click();
  expect((await sent).postDataJSON()).toEqual({ pincode: "560001", area: "MG Road", city: "Bengaluru" });

  const panel = page.getByRole("dialog", { name: "Mark 560001 live" });
  await expect(panel).toContainText("Messages 2 people");
  await expect(panel).toContainText("Mane Man now comes to MG Road");
  await panel.getByRole("button", { name: "Send to 2" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Live. 2 messages on their way." })).toHaveText(
    "Live. 2 messages on their way.",
  );
});

test("says so when the pincode is held already, and adds nothing", async ({ page }) => {
  await open(page, { "POST /api/pincodes": fails(409, "pincode_held") }, { ...AREAS, areas: [...AREAS.areas, UNHELD] });
  await page.getByRole("button", { name: "Add 560001, then mark live" }).click();
  const adding = page.getByRole("dialog", { name: "Add 560001" });
  await adding.getByLabel(areasCopy.areas.add.area).fill("MG Road");
  await adding.getByLabel(areasCopy.areas.add.city).selectOption("Bengaluru");
  await adding.getByRole("button", { name: areasCopy.areas.add.add }).click();
  await expect(adding.getByRole("alert")).toHaveText(areasCopy.areas.add.errors.pincode_held);
  await expect(page.getByRole("dialog", { name: "Mark 560001 live" })).toHaveCount(0);
});

test("offers no way to add a pincode to one whose access does not reach it, and says why there is none", async ({
  page,
}) => {
  const viewer = json({
    signed_in_as: "growth@maneman.in",
    sign_out: "/cdn-cgi/access/logout",
    cities: [],
    every_city: true,
    staff: {
      enforced: true,
      listed: true,
      roles: rolesOf([{ department: "growth", level: "view", geography: "national", place: null }]),
      may_call: ["GET /api/health", "GET /api/whoami", "GET /api/waitlist", "GET /api/service-area"],
    },
  });
  await open(page, { "GET /api/whoami": viewer }, { ...AREAS, areas: [...AREAS.areas, UNHELD] });
  const row = page.getByRole("row").filter({ hasText: "560001" });
  await expect(row).toContainText(areasCopy.waitlist.notHeld);
  await expect(row.getByRole("button")).toHaveCount(0);
});
