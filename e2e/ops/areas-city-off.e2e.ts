// Serving a pincode in a city switched off switches the city on (docs/decisions/0327-a-city-switched-off.md), so each
// way Areas serves one says so first, and only while it is true: Served's check, its launch check, a launch
// scheduled, and Waiting's mark-live, a pincode added there first included.
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import {
  ADDED,
  answer,
  AREAS,
  json,
  keeping,
  PREVIEW,
  SERVICE_AREA,
  UNHELD,
  type Answers,
  type OpsReply,
} from "./fixtures.ts";
import { open, posted } from "./settings-fixtures.ts";
import * as areasCopy from "../../apps/ops/src/content/areas.ts";
import { review } from "../../packages/ui/words.ts";

const { served, launch, launches, add } = areasCopy.areas;

/** A second Gurgaon pincode, not served, beside SERVICE_AREA's 122018. */
const SECTOR_66 = { ...ADDED, pincode: "122019", area: "Sector 66", city: "Gurgaon", waiting: 0, to_alert: 0 };

const areaWith = (off: string[]): OpsReply<"/api/service-area"> => ({
  ...SERVICE_AREA,
  pincodes: [...SERVICE_AREA.pincodes, SECTOR_66],
  off_cities: off,
});

/** Settings › Areas with `off` switched off. */
const openAreas = (page: Page, off: string[], extra: Answers = {}) =>
  open(page, "/settings/areas", { "GET /api/service-area": json(areaWith(off)), ...extra });

/** Gurgaon's tab: Delhi's opens first. */
const gurgaon = (page: Page) => page.getByRole("button", { name: /^Gurgaon · / }).click();

/** Serves a pincode from its row's drawer. */
async function serve(page: Page, pincode: string) {
  await page.getByRole("button", { name: served.editLabel(pincode) }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel(served.columns[2]).setChecked(true);
  await drawer.getByRole("button", { name: served.save }).click();
}

// Served at once, with no question: Gurgaon came back on with nothing said.
test("asks before serving a pincode in a city switched off, then no more once it is on", async ({ page }) => {
  const area = keeping(areaWith(["Gurgaon"]));
  await openAreas(page, ["Gurgaon"], {
    "GET /api/service-area": area.read,
    "POST /api/service-area": area.to(areaWith([]), json({ changed: 1, served: 2, alerted: 0 })),
  });
  await gurgaon(page);
  await serve(page, "122018");
  const check = page.getByRole("dialog", { name: served.chosen.serveCheck(1, "Gurgaon") });
  await expect(check).toContainText(launch.switchesOn("Gurgaon"));
  const sent = posted(page, "/api/service-area");
  await check.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ changes: [{ pincode: "122018", served: true }] });

  // Gurgaon is on now: its next pincode is served at once.
  const next = posted(page, "/api/service-area");
  await serve(page, "122019");
  expect((await next).postDataJSON()).toMatchObject({ changes: [{ pincode: "122019", served: true }] });
  await expect(page.getByText(launch.switchesOn("Gurgaon"))).toHaveCount(0);
});

// A file that served one Gurgaon pincode and re-dated a served Delhi one asked "Serve 2 pincodes in Gurgaon?".
test("asks of a file only about the pincodes it serves, not those it re-dates", async ({ page }) => {
  await openAreas(page, ["Gurgaon"]);
  await page.getByLabel(served.upload.label).setInputFiles({
    name: "service-area.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("pincode,served,launch_on\n122018,yes,\n110017,yes,2026-08-01\n"),
  });
  await page.getByRole("button", { name: served.upload.apply }).click();
  const check = page.getByRole("dialog", { name: served.chosen.serveCheck(1, "Gurgaon") });
  await expect(check).toContainText(launch.switchesOn("Gurgaon"));
});

test("says it in the launch check where serving messages people, and not for a city switched on", async ({ page }) => {
  await openAreas(page, ["Delhi"]);
  await serve(page, "110024");
  await expect(page.getByRole("dialog", { name: launch.label("110024") })).toContainText(launch.switchesOn("Delhi"));

  await openAreas(page, []);
  await serve(page, "110024");
  await expect(page.getByRole("dialog", { name: launch.label("110024") })).not.toContainText(
    launch.switchesOn("Delhi"),
  );
});

test("says a launch scheduled for a city switched off switches it on as it goes live", async ({ page }) => {
  await openAreas(page, ["Gurgaon"], { "GET /api/pincode-launches/readiness": json({ checks: [] }) });
  await gurgaon(page);
  await page.getByRole("checkbox", { name: served.chosen.one("122018") }).check();
  await page.getByRole("button", { name: launches.schedule }).click();
  await expect(page.getByRole("group", { name: launches.scheduleTitle(1, "Gurgaon") })).toContainText(
    launches.switchesOn("Gurgaon"),
  );
});

test("says it when a pincode of a city switched off is marked live from Waiting", async ({ page }) => {
  await answer(page, {
    "GET /api/waitlist": json(AREAS),
    "POST /api/pincodes/400050/launch": json({ ...PREVIEW, city_off: true }),
  });
  await page.goto("/waitlist");
  await page.getByRole("button", { name: /^Mark 400050 live/ }).click();
  await expect(page.getByRole("dialog", { name: launch.label("400050") })).toContainText(launch.switchesOn("Mumbai"));
});

// A pincode added on Waiting, then marked live, launched its city with nothing said.
test("says it for a pincode added on Waiting, then marked live", async ({ page }) => {
  const preview = { pincode: "560001", waiting: 3, in_city: 0, alerts: 2, launched: false, city_off: true };
  await answer(page, {
    "GET /api/waitlist": json({ ...AREAS, areas: [...AREAS.areas, UNHELD] }),
    "POST /api/pincodes": json(ADDED, 201),
    "POST /api/pincodes/560001/launch": json(preview),
  });
  await page.goto("/waitlist");
  await page.getByRole("button", { name: "Add 560001, then mark live" }).click();
  const adding = page.getByRole("region", { name: "Add 560001" });
  await adding.getByLabel(add.area).fill("MG Road");
  await adding.getByLabel(add.city).selectOption("Bengaluru");
  await adding.getByRole("button", { name: add.add }).click();
  await expect(page.getByRole("dialog", { name: launch.label("560001") })).toContainText(
    launch.switchesOn("Bengaluru"),
  );
});
