// Settings' Areas and Closed days: where visits are offered, and the days they are not
// (docs/decisions/0061-ops-editable-inputs.md). Each shows a change that cannot
// quietly be taken back before it is made
// (docs/decisions/0071-what-ops-see-before-a-setting-changes.md), and says what
// went wrong, of the box it went wrong in, when a figure is refused.
//
// The refusals are the API's own shape: invalid_request, with the fields it
// names (src/http/errors.ts).

import { WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import {
  BLACKOUTS,
  changedBy,
  empty,
  fails,
  json,
  SERVICE_AREA,
  type Answer,
  type Answers,
  type Call,
  type OpsReply,
} from "./fixtures.ts";
import { deleting } from "../../apps/ops/src/content/common.ts";
import { open, posted } from "./settings-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { pressTwice } from "./twice.ts";
import { shortDate } from "../../packages/web-kit/dates.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { tables } from "../../packages/ui/words.ts";

test.describe("the service area", () => {
  const served = opsCopy.areas.served;
  const row = (page: Page, pincode: string) =>
    page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: pincode, exact: true }) });

  type Pincode = OpsReply<"/api/service-area">["pincodes"][number];

  /** One we do not hold yet. */
  const BANDRA: Pincode = {
    pincode: "400050",
    area: "Bandra West",
    neighbourhoods: [],
    city: "Mumbai",
    served: false,
    launch_on: null,
    waiting: 0,
    to_alert: 0,
    paused_until: null,
    deletable: false,
  };

  /** The service area, its pincodes read as `left` once the write `call` is answered. */
  const areaAfter = (call: Call, reply: Answer, left: readonly Pincode[]): Answers => {
    const area = changedBy(SERVICE_AREA, { ...SERVICE_AREA, pincodes: left }, reply);
    return { "GET /api/service-area": area.read, [call]: area.write };
  };

  /** The pincodes with one of them changed. */
  const but = (pincode: string, changed: Partial<Pincode>): Pincode[] =>
    SERVICE_AREA.pincodes.map((each) => (each.pincode === pincode ? { ...each, ...changed } : each));

  /** Opens a pincode's drawer from its row, changes what is asked, and saves it. */
  async function change(
    page: Page,
    pincode: string,
    to: { area?: string; served?: boolean; launchOn?: string },
  ): Promise<void> {
    await page.getByRole("button", { name: served.editLabel(pincode) }).click();
    const drawer = page.getByRole("dialog");
    if (to.area !== undefined) await drawer.getByLabel(served.columns[1]).fill(to.area);
    if (to.served !== undefined) await drawer.getByLabel(served.columns[2]).setChecked(to.served);
    if (to.launchOn !== undefined) await drawer.getByLabel(served.columns[3]).fill(to.launchOn);
    await drawer.getByRole("button", { name: served.save }).click();
  }

  test("lists one city at a time, since 198 pincodes is not a page", async ({ page }) => {
    await open(page, "/settings/areas");
    await expect(page.getByRole("button", { name: "Delhi · 1 of 2" })).toBeVisible();
    await expect(row(page, "110017")).toContainText("Saket");
    // Gurgaon's pincode is not drawn until its city is chosen.
    await expect(row(page, "122018")).toHaveCount(0);

    await page.getByRole("button", { name: "Gurgaon · 0 of 1" }).click();
    await expect(row(page, "122018")).toContainText("Sec65");
  });

  // Names the API refuses closed the drawer, lost what was typed, and said the pincode was unknown (ADR 0347).
  test("keeps a pincode's drawer open, as typed, on neighbourhoods the API would refuse", async ({ page }) => {
    await open(page, "/settings/areas");
    await page.getByRole("button", { name: served.editLabel("110017") }).click();
    const drawer = page.getByRole("dialog");
    const box = drawer.getByLabel(served.neighbourhoods.label);
    await box.fill("Saket; Sector 45/46");
    let sent = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/api/service-area")) sent += 1;
    });
    await drawer.getByRole("button", { name: served.save }).click();
    await expect(drawer).toContainText(served.badNeighbourhoods("110017"));
    await expect(box).toHaveValue("Saket; Sector 45/46");
    expect(sent).toBe(0);
  });

  // A pincode added by mistake could only be left unserved.
  test("deletes a pincode we do not go to that nothing names, from its drawer", async ({ page }) => {
    const left = SERVICE_AREA.pincodes.filter((each) => each.pincode !== "122018");
    await open(page, "/settings/areas", areaAfter("DELETE /api/pincodes/122018", empty(), left));
    // Five wait at Lajpat Nagar, so it stays.
    await page.getByRole("button", { name: served.editLabel("110024") }).click();
    await expect(page.getByRole("dialog").getByRole("button", { name: deleting.label("110024") })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Gurgaon · 0 of 1" }).click();
    await page.getByRole("button", { name: served.editLabel("122018") }).click();
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("button", { name: deleting.label("122018") }).click();
    const sent = page.waitForRequest(
      (request) => request.method() === "DELETE" && request.url().endsWith("/api/pincodes/122018"),
    );
    await drawer.getByRole("button", { name: deleting.confirm, exact: true }).click();
    await sent;
    await expect(page.getByRole("status").filter({ hasText: served.deleted("122018") })).toBeVisible();
    await expect(row(page, "122018")).toHaveCount(0);
    // It was Gurgaon's only one, so its tab is gone: Delhi's are shown, not an empty table under no tab.
    await expect(page.getByRole("button", { name: "Delhi · 1 of 2" })).toHaveAttribute("aria-current", "true");
    await expect(row(page, "110017")).toBeVisible();
  });

  // On a phone the table's head shows only its box that chooses every pincode, its words beside it, since the heads
  // that would say what it ticks are read aloud only; the bar's Sort by orders the cards
  // (docs/decisions/0236-second-design-pass.md), so the heads' sorts are not shown there.
  test("shows only the box that chooses every pincode in the head on a phone, its words beside it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/settings/areas");
    const words = page.locator("thead").getByText(opsCopy.areas.served.chosen.all);
    await expect(page.locator("thead input[type=checkbox]")).toBeVisible();
    await expect(page.getByRole("combobox", { name: tables.sortBy })).toBeVisible();
    for (const sort of await page.locator("thead button").all()) await expect(sort).toBeHidden();
    await words.click();
    await expect(page.getByRole("checkbox", { name: opsCopy.areas.served.chosen.all })).toBeChecked();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(words).toBeHidden();
  });

  test("narrows a city’s pincodes to those served or not, or by a search", async ({ page }) => {
    await open(page, "/settings/areas");
    const rows = page.getByRole("table").getByRole("row");
    const narrow = page.getByRole("search", { name: opsCopy.areas.served.narrow });
    await narrow.getByLabel(opsCopy.areas.tabs.served).selectOption("No");
    await expect(rows).toHaveCount(2);
    await expect(row(page, "110024")).toBeVisible();
    await narrow.getByLabel(opsCopy.areas.tabs.served).selectOption("");
    await narrow.getByLabel(opsCopy.tables.search).fill("saket");
    await expect(rows).toHaveCount(2);
    await expect(row(page, "110017")).toBeVisible();
  });

  // A row was changed in its drawer, then saved by a Save under the table that said "No changes." until then.
  test("saves a pincode from its drawer, sending only what changed", async ({ page }) => {
    const reply = json({ changed: 1, served: 1, alerted: 0 });
    const left = but("110017", { launch_on: "2026-09-02" });
    await open(page, "/settings/areas", areaAfter("POST /api/service-area", reply, left));
    await expect(page.getByText(opsCopy.review.nothing)).toHaveCount(0);
    const sent = posted(page, "/api/service-area");
    await change(page, "110017", { launchOn: "2026-09-02" });
    expect((await sent).postDataJSON()).toEqual({
      changes: [{ pincode: "110017", served: true, launch_on: "2026-09-02" }],
    });
    await expect(page.getByRole("status").filter({ hasText: "One pincode changed." })).toBeVisible();
    await expect(row(page, "110017")).toContainText("2 Sep");
  });

  // Launch messages read "we now come to Sec91", with no way to say it better.
  test("sends a better name for an area, and refuses one a spreadsheet would run", async ({ page }) => {
    await open(page, "/settings/areas", {
      "POST /api/service-area": json({ changed: 1, served: 1, alerted: 0 }),
    });
    await page.getByRole("button", { name: "Gurgaon · 0 of 1" }).click();
    await change(page, "122018", { area: "=Sector 65" });
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("alert")).toContainText("122018: 2–40 characters");

    await drawer.getByLabel(served.columns[1]).fill("Sector 65 ");
    const sent = posted(page, "/api/service-area");
    await drawer.getByRole("button", { name: served.save }).click();
    expect((await sent).postDataJSON()).toEqual({
      changes: [{ pincode: "122018", served: false, launch_on: null, area: "Sector 65" }],
    });
    await expect(drawer).toBeHidden();
  });

  // "Serve all of Bengaluru" and "Stop serving Bengaluru" were the page's first buttons, and acted at a press.
  // The choice landed in the list above, out of sight, and nothing seemed to happen.
  test("chooses from the reach the pincodes beyond every ring, and takes the focus to what was chosen", async ({
    page,
  }) => {
    await open(page, "/settings/areas", {
      "GET /api/service-area/reach": json({
        technicians: [
          {
            id: "t1",
            name: "Imran Qureshi",
            initials: "IQ",
            home: { lat: 28.53, lng: 77.21 },
            radius_km: 10,
            ring_km: 15,
          },
        ],
        pincodes: [
          {
            pincode: "110017",
            area: "Saket",
            served: true,
            paused_until: null,
            centre: { lat: 28.75, lng: 77.24 },
            nearest: { technician_id: "t1", km: 24.5 },
            reached: false,
            reached_by: [],
          },
        ],
      }),
    });
    await page.getByRole("button", { name: opsCopy.areas.reach.chooseUnreached(["110017"]) }).click();
    await expect(page.getByRole("button", { name: served.chosen.clear })).toBeFocused();
    await expect(page.getByRole("button", { name: served.chosen.clear })).toBeInViewport();
    await expect(page.getByText(served.chosen.count(1), { exact: true })).toBeVisible();
  });

  test("serves or stops the pincodes chosen, once asked", async ({ page }) => {
    const reply = json({ changed: 1, served: 0, alerted: 0 });
    await open(page, "/settings/areas", {
      ...areaAfter("POST /api/service-area", reply, but("110017", { served: false })),
      "GET /api/service-area/stop-impact": json({ visits: 0, clients: 0 }),
    });
    await expect(page.getByRole("button", { name: served.chosen.stop })).toHaveCount(0);
    await page.getByRole("checkbox", { name: served.chosen.one("110017") }).check();
    await expect(page.getByText(served.chosen.count(1))).toBeVisible();
    await page.getByRole("button", { name: served.chosen.stop }).click();

    const check = page.getByRole("group", { name: served.chosen.stopCheck(1, "Delhi") });
    await expect(check).toBeFocused();
    const sent = posted(page, "/api/service-area");
    await check.getByRole("button", { name: opsCopy.review.send }).click();
    expect((await sent).postDataJSON()).toEqual({
      changes: [{ pincode: "110017", served: false, launch_on: "2026-09-01" }],
    });
    await expect(page.getByRole("button", { name: "Delhi · 0 of 2" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: served.chosen.one("110017") })).not.toBeChecked();
  });

  // A colleague's change may be read while a drawer is open: sent back as the drawer opened on it, it would be undone.
  test("shows a colleague's change after one of ours, and sends back none of it from a drawer open by then", async ({
    page,
  }) => {
    const ours = but("110024", { launch_on: "2026-11-01" });
    const stopped = { area: "Malviya Nagar South", served: false };
    const theirs = ours.map((each) => (each.pincode === "110017" ? { ...each, ...stopped } : each));
    const { promise: meanwhile, resolve: answerRead } = Promise.withResolvers<undefined>();
    const reply = json({ changed: 1, served: 1, alerted: 0 });
    const area = changedBy(SERVICE_AREA, { ...SERVICE_AREA, pincodes: theirs }, reply);
    let saved = false;
    let readAgain = false;
    await open(page, "/settings/areas", {
      "GET /api/service-area": async (route) => {
        readAgain = saved;
        if (readAgain) await meanwhile;
        await area.read(route);
      },
      "POST /api/service-area": (route) => {
        saved = true;
        return area.write(route);
      },
    });
    await change(page, "110024", { launchOn: "2026-11-01" });
    await expect.poll(() => readAgain).toBe(true);
    await page.getByRole("button", { name: served.editLabel("110017") }).click();
    answerRead(undefined);
    await expect(row(page, "110017")).toContainText("Malviya Nagar South");

    const drawer = page.getByRole("dialog");
    await drawer.getByLabel(served.columns[3]).fill("2026-09-02");
    const sent = posted(page, "/api/service-area");
    await drawer.getByRole("button", { name: served.save }).click();
    expect((await sent).postDataJSON()).toEqual({
      changes: [{ pincode: "110017", served: false, launch_on: "2026-09-02" }],
    });
  });

  // A launch could only be today: ops served a city's pincodes on the morning they meant to open it.
  test("schedules unserved pincodes for a later day, saying what the city still needs first", async ({ page }) => {
    const words = opsCopy.areas;
    await open(page, "/settings/areas", {
      "GET /api/pincode-launches/readiness": json({
        checks: [
          { check: "technicians", ready: true, count: 2 },
          { check: "stockroom", ready: false, count: 0 },
        ],
      }),
      "POST /api/pincode-launches": json(
        {
          id: "11111111-1111-4111-8111-111111111111",
          city: "Delhi",
          go_live_on: "2026-11-05",
          state: "scheduled",
          pincodes: [{ pincode: "110024", area: "Lajpat Nagar" }],
          created_by: "ops@localhost",
          created_at: "2026-10-25T10:00:00.000Z",
          live_at: null,
          alerted: null,
          cancelled_at: null,
          held_because: null,
        },
        201,
      ),
    });
    await page.getByRole("checkbox", { name: served.chosen.one("110024") }).check();
    await page.getByRole("button", { name: words.launches.schedule }).click();
    const form = page.getByRole("group", { name: words.launches.scheduleTitle(1, "Delhi") });
    await expect(form.getByText(words.readiness.checks.stockroom(false))).toBeVisible();
    // Without a stockroom the launch waits, as the cron serves it on its day.
    await expect(form.getByText(words.readiness.blocks)).toBeVisible();
    await form.getByLabel(words.launches.day).fill("2026-11-05");
    const sent = posted(page, "/api/pincode-launches");
    await form.getByRole("button", { name: words.launches.schedule }).click();
    expect((await sent).postDataJSON()).toEqual({ city: "Delhi", pincodes: ["110024"], go_live_on: "2026-11-05" });
    await expect(
      page.getByRole("status").filter({ hasText: words.launches.scheduled(1, shortDate("2026-11-05")) }),
    ).toBeVisible();
  });

  // Stopping was the only way to take no new clients, which stopped everyone already booked too.
  test("pauses a served pincode till a day, and shows it paused", async ({ page }) => {
    const words = opsCopy.areas.pause;
    const left = but("110017", { paused_until: "2026-11-05" });
    await open(page, "/settings/areas", areaAfter("POST /api/service-area/pause", json({ changed: 1 }), left));
    await page.getByRole("checkbox", { name: served.chosen.one("110017") }).check();
    await page.getByRole("button", { name: words.pause }).click();
    const form = page.getByRole("group", { name: words.title(1) });
    await form.getByLabel(words.until).fill("2026-11-05");
    const sent = posted(page, "/api/service-area/pause");
    await form.getByRole("button", { name: words.pause }).click();
    expect((await sent).postDataJSON()).toEqual({ pincodes: ["110017"], until: "2026-11-05" });
    await expect(row(page, "110017")).toContainText(words.chip(shortDate("2026-11-05")));
  });

  test("chooses every pincode shown at once, and asks before serving any that would message people", async ({
    page,
  }) => {
    await open(page, "/settings/areas");
    await page.getByRole("checkbox", { name: served.chosen.all }).check();
    await expect(page.getByText(served.chosen.count(2))).toBeVisible();
    await page.getByRole("button", { name: served.chosen.serve, exact: true }).click();
    await expect(page.getByRole("region", { name: "Mark 110024 live" })).toBeFocused();
  });

  // Serving a pincode here sent none of the launch alerts the waitlist's launch sends. It had a
  // launch panel of its own; it now opens the one Waiting uses.
  test("says who serving a pincode will message, and messages them only once ops agree", async ({ page }) => {
    await open(page, "/settings/areas", {
      "POST /api/service-area": json({ changed: 1, served: 2, alerted: 3 }),
    });
    await change(page, "110024", { served: true });

    const check = page.getByRole("region", { name: "Mark 110024 live" });
    await expect(check).toBeFocused();
    await expect(check).toContainText("Messages 3 people");
    await expect(check).toContainText("110024, Lajpat Nagar: 3 opted in.");
    await expect(check).toContainText("2 didn’t opt in and won’t be messaged.");

    const sent = posted(page, "/api/service-area");
    await check.getByRole("button", { name: "Save and send to 3" }).click();
    expect((await sent).postDataJSON()).toEqual({
      changes: [{ pincode: "110024", served: true, launch_on: null }],
    });
    await expect(page.getByRole("status").filter({ hasText: "3 WhatsApp messages sending." })).toBeVisible();
  });

  test("says so when a change would leave nowhere served", async ({ page }) => {
    await open(page, "/settings/areas", {
      "POST /api/service-area": fails(400, "no_service_area"),
    });
    await change(page, "110017", { served: false });
    await expect(page.getByRole("alert")).toContainText(opsCopy.areas.served.errors.no_service_area);
    await expect(row(page, "110017")).toContainText(served.yes);
  });

  /** Serves Lajpat Nagar through the launch panel, which a city not ready refuses. */
  async function serveLajpatNagar(page: Page): Promise<void> {
    await change(page, "110024", { served: true });
    const panel = page.getByRole("region", { name: "Mark 110024 live" });
    await panel.getByRole("button", { name: "Save and send to 3" }).click();
    await expect(page.getByRole("alert")).toContainText(served.errors.not_ready);
  }

  // Mumbai went live weeks before anyone there could fit, so its first fits could not be booked.
  test("holds a launch in a city not ready, which an Admin may make all the same, saying why", async ({ page }) => {
    const launched = { ...SERVICE_AREA, pincodes: but("110024", { served: true, to_alert: 0 }) };
    const area = changedBy(SERVICE_AREA, launched, json({ changed: 1, served: 2, alerted: 3 }));
    const refusedUnlessWhy: Answer = (route) =>
      (route.request().postDataJSON() as { not_ready_reason?: string }).not_ready_reason === undefined
        ? fails(409, "not_ready", ["110024"])(route)
        : area.write(route);
    await open(page, "/settings/areas", {
      "GET /api/service-area": area.read,
      "POST /api/service-area": refusedUnlessWhy,
    });
    await serveLajpatNagar(page);
    await expect(row(page, "110024")).toContainText(served.no);

    const anyway = page.getByRole("button", { name: opsCopy.areas.notReady.launch });
    await expect(anyway).toBeDisabled();
    await page.getByLabel(opsCopy.areas.notReady.label).fill("Fitter from Delhi travelling in for the first fits");
    const sent = posted(page, "/api/service-area");
    await anyway.click();
    expect((await sent).postDataJSON()).toEqual({
      changes: [{ pincode: "110024", served: true, launch_on: null }],
      not_ready_reason: "Fitter from Delhi travelling in for the first fits",
    });
    await expect(page.getByRole("status").filter({ hasText: "3 WhatsApp messages sending." })).toBeVisible();
    await expect(row(page, "110024")).toContainText(served.yes);
  });

  test("offers no way past a city not ready to one who is not a national Admin", async ({ page }) => {
    await open(page, "/settings/areas", {
      "GET /api/whoami": json({
        signed_in_as: "growth@maneman.in",
        sign_out: null,
        staff: {
          enforced: true,
          listed: true,
          roles: rolesOf([{ department: "growth", level: "manage", geography: "national", place: null }]),
          may_call: Object.keys(ROUTE_NEEDS),
        },
        cities: ["Delhi", "Gurgaon"],
        every_city: true,
      } satisfies OpsReply<"/api/whoami">),
      "POST /api/service-area": fails(409, "not_ready", ["110024"]),
    });
    await serveLajpatNagar(page);
    await expect(page.getByLabel(opsCopy.areas.notReady.label)).toHaveCount(0);
    await expect(page.getByRole("button", { name: opsCopy.areas.notReady.launch })).toHaveCount(0);
  });

  const upload = (page: Page, csv: string) =>
    page.getByLabel(opsCopy.areas.served.upload.label).setInputFiles({
      name: "service-area.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });

  // The table kept the old values after an upload, and the next Save put them back.
  test("shows a file’s changes, then saves the file’s values", async ({ page }) => {
    const reply = json({ changed: 1, served: 2, alerted: 0 });
    const left = but("110024", { launch_on: "2026-11-01" });
    await open(page, "/settings/areas", areaAfter("POST /api/service-area", reply, left));
    await upload(page, "pincode,served,launch_on\n110017,yes,2026-09-01\n110024,no,2026-11-01\n");
    const preview = page.getByRole("row").filter({ hasText: "110024" }).last();
    await expect(preview).toContainText(opsCopy.cities.list.notServed);
    await expect(preview).toContainText("Not served, launch 2026-11-01");

    const sent = posted(page, "/api/service-area");
    await page.getByRole("button", { name: opsCopy.areas.served.upload.apply }).click();
    expect((await sent).postDataJSON()).toEqual({
      changes: [{ pincode: "110024", served: false, launch_on: "2026-11-01" }],
    });
    // The file's own table stays until the save is answered: the list's row is read once it has gone.
    await expect(page.getByRole("button", { name: opsCopy.areas.served.upload.apply })).toHaveCount(0);
    await expect(row(page, "110024")).toContainText("1 Nov");
  });

  // A pincode served from a later day was served at once.
  test("will not serve a pincode from a day still to come", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-10-04T06:00:00.000Z"));
    await open(page, "/settings/areas");
    await change(page, "110024", { served: true, launchOn: "2026-10-20" });
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
      "110024: the launch date must be today or earlier",
    );
  });

  // No screen could add a pincode the reference file does not hold.
  test("adds a pincode the file does not hold, unserved, in its city’s list", async ({ page }) => {
    const left = [...SERVICE_AREA.pincodes, BANDRA];
    await open(page, "/settings/areas", areaAfter("POST /api/pincodes", json(BANDRA, 201), left));
    // From the page's head, as the redesign draws it.
    await page.getByRole("button", { name: opsCopy.areas.add.title }).click();
    const form = page.getByRole("dialog", { name: opsCopy.areas.add.title });
    await expect(form.getByText(WAITING_FOR.pincode, { exact: true })).toBeVisible();
    await form.getByLabel(opsCopy.areas.add.pincode).fill("400050");
    await form.getByLabel(opsCopy.areas.add.area).fill("Bandra West");
    await form.getByLabel(opsCopy.areas.add.city).selectOption("Mumbai");
    const sent = posted(page, "/api/pincodes");
    let adds = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/api/pincodes")) adds += 1;
    });
    // However fast Add is pressed twice, the pincode is sent once.
    await pressTwice(form.getByRole("button", { name: opsCopy.areas.add.add }));
    expect((await sent).postDataJSON()).toEqual({ pincode: "400050", area: "Bandra West", city: "Mumbai" });

    await expect(page.getByRole("status").filter({ hasText: "400050 added to Mumbai." })).toHaveText(
      "400050 added to Mumbai.",
    );
    await expect(form).toBeHidden();
    expect(adds).toBe(1);
    await expect(page.getByRole("button", { name: "Mumbai · 0 of 1" })).toHaveAttribute("aria-current", "true");
    await expect(row(page, "400050")).toContainText("Bandra West");
  });

  // Opening a city meant typing each of its pincodes, and a name for each, one at a time.
  test("adds a district's pincodes from India Post's list, leaving out those held", async ({ page }) => {
    const directory = opsCopy.areas.directory;
    const bandra = {
      pincode: "400050",
      district: "MUMBAI",
      area: "Bandra West",
      offices: ["Bandra West SO"],
      latitude: null,
      longitude: null,
      held: null,
    };
    const fort = { ...bandra, pincode: "400001", area: "Fort", held: { city: "Mumbai", area: "Fort", served: true } };
    const reply = json({ added: [BANDRA], held: [], unlisted: [] }, 201);
    await open(page, "/settings/areas", {
      "GET /api/pincode-directory/states": json({ states: ["MAHARASHTRA"] }),
      "GET /api/pincode-directory/districts": json({
        districts: [{ state: "MAHARASHTRA", district: "MUMBAI", pincodes: 2, held: 1 }],
      }),
      "GET /api/pincode-directory/pincodes": json({ pincodes: [bandra, fort] }),
      ...areaAfter("POST /api/pincodes/from-directory", reply, [...SERVICE_AREA.pincodes, BANDRA]),
    });
    const form = page.getByRole("group", { name: directory.title });
    await form.getByLabel(directory.state).selectOption("MAHARASHTRA");
    await form.getByLabel(directory.district("Mumbai", 2, 1)).check();
    await form.getByRole("button", { name: directory.show }).click();
    await expect(form.getByLabel(directory.tick("400001", "Fort"))).toBeDisabled();
    await expect(form.getByLabel(directory.tick("400050", "Bandra West"))).toBeChecked();
    // One already held is greyed out too, so a list held whole reads as nothing to add.
    const ink = (pincode: string) =>
      form
        .getByRole("row", { name: new RegExp(pincode) })
        .getByRole("rowheader")
        .evaluate((cell) => getComputedStyle(cell).color);
    expect(await ink("400001")).not.toBe(await ink("400050"));

    await form.getByLabel(directory.city).selectOption("Mumbai");
    const sent = posted(page, "/api/pincodes/from-directory");
    await form.getByRole("button", { name: directory.add(1) }).click();
    expect((await sent).postDataJSON()).toEqual({
      city: "Mumbai",
      pincodes: [{ pincode: "400050", area: "Bandra West" }],
    });
    await expect(page.getByRole("status").filter({ hasText: directory.added(1, "Mumbai", 0) })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mumbai · 0 of 1" })).toHaveAttribute("aria-current", "true");
    await expect(row(page, "400050")).toContainText("Bandra West");
  });

  // Ten districts were the most at a time, so Delhi's eleven took two looks.
  test("shows the pincodes of a state's districts at once, and leaves nothing to tick where all are held", async ({
    page,
  }) => {
    const directory = opsCopy.areas.directory;
    const districts = Array.from({ length: 11 }, (_, at) => `DISTRICT ${String(at + 1)}`);
    const fort = {
      pincode: "400001",
      district: "DISTRICT 1",
      area: "Fort",
      offices: ["Fort SO"],
      latitude: null,
      longitude: null,
      held: { city: "Mumbai", area: "Fort", served: false },
    };
    await open(page, "/settings/areas", {
      "GET /api/pincode-directory/states": json({ states: ["MAHARASHTRA"] }),
      "GET /api/pincode-directory/districts": json({
        districts: districts.map((district) => ({ state: "MAHARASHTRA", district, pincodes: 1, held: 1 })),
      }),
      "GET /api/pincode-directory/pincodes": json({ pincodes: [fort] }),
    });
    const form = page.getByRole("group", { name: directory.title });
    await form.getByLabel(directory.state).selectOption("MAHARASHTRA");
    for (const at of districts.keys()) {
      await form.getByLabel(directory.district(`District ${String(at + 1)}`, 1, 1)).check();
    }
    const asked = page.waitForRequest((request) => request.url().includes("/api/pincode-directory/pincodes"));
    await form.getByRole("button", { name: directory.show }).click();
    expect(new URL((await asked).url()).searchParams.getAll("district")).toEqual(districts);
    await expect(form.getByLabel(directory.all)).toBeDisabled();
    await expect(form.getByLabel(directory.tick("400001", "Fort"))).toBeDisabled();
  });

  test("adds a file's new pincodes first, naming any India Post does not list, then shows its changes", async ({
    page,
  }) => {
    const words = opsCopy.areas.served.upload;
    await open(page, "/settings/areas", {
      "POST /api/pincodes/from-directory": json(
        {
          added: [{ ...SERVICE_AREA.pincodes[2], pincode: "400050", area: "Bandra West", city: "Mumbai" }],
          held: [],
          unlisted: ["400099"],
        },
        201,
      ),
    });
    await upload(
      page,
      "pincode,city,area,served,launch_on\n400050,Mumbai,Bandra West,no,2026-09-01\n400099,Mumbai,,no,\n",
    );
    await expect(page.getByText(words.adds(2))).toBeVisible();
    const sent = posted(page, "/api/pincodes/from-directory");
    await page.getByRole("button", { name: words.add(2) }).click();
    expect((await sent).postDataJSON()).toEqual({
      city: "Mumbai",
      pincodes: [{ pincode: "400050", area: "Bandra West" }, { pincode: "400099" }],
    });
    await expect(page.getByRole("status").filter({ hasText: words.added(1, ["400099"]) })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "Not served, launch 2026-09-01" })).toBeVisible();
    await expect(page.getByRole("button", { name: words.apply })).toBeVisible();
  });

  test("refuses a pincode the API could not hold before it is sent", async ({ page }) => {
    await open(page, "/settings/areas");
    // From the page's head, as the redesign draws it.
    await page.getByRole("button", { name: opsCopy.areas.add.title }).click();
    const form = page.getByRole("dialog", { name: opsCopy.areas.add.title });
    await form.getByLabel(opsCopy.areas.add.pincode).fill("012345");
    await expect(form.getByRole("alert")).toHaveText(opsCopy.areas.add.badPincode);
    // The refusal is the box's own: a screen reader hears it with the box.
    await expect(form.getByLabel(opsCopy.areas.add.pincode)).toHaveAccessibleDescription(opsCopy.areas.add.badPincode);
    await expect(form.getByLabel(opsCopy.areas.add.pincode)).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByRole("button", { name: opsCopy.areas.add.add })).toBeDisabled();
  });

  // A file without its served column switched every pincode in it off.
  test("refuses a file that leaves out one of its three columns", async ({ page }) => {
    await open(page, "/settings/areas");
    await upload(page, "pincode,launch_on\n110017,2026-09-01\n");
    await expect(page.getByRole("alert")).toContainText("Not the file from Download CSV");
    await expect(page.getByRole("button", { name: opsCopy.areas.served.upload.apply })).toHaveCount(0);
  });
});

// The days no visit is offered, which the runbook's SQL set before (docs/decisions/0088-every-policy-in-the-console.md).
test.describe("the blackout days", () => {
  // In 2026, so the closed days of 2027 and 2028 carry their year, as a day of another year is written.
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-10-04T06:00:00.000Z"));
  });

  /** The form that closes days, opened from the page's head. */
  async function closeDays(page: Page) {
    await page.getByRole("button", { name: settingsCopy.blackouts.formTitle }).click();
    return page.getByRole("dialog", { name: settingsCopy.blackouts.formTitle });
  }

  test("lists the days run together, why, who added them, and what is still booked on them", async ({ page }) => {
    await open(page, "/settings/closed-days");
    const diwali = page.getByRole("listitem").filter({ hasText: "29 to 30 Oct 2027 · Every city · Diwali" });
    await expect(diwali).toContainText("Closed by ops@maneman.in on 20 Sep 2027");
    await expect(diwali).toContainText("3 visits are still booked. Move them on the dispatch board.");
    // The way to those visits opens the board on the run's first day.
    await expect(diwali.getByRole("link", { name: "See 29 to 30 Oct 2027 on the board" })).toHaveAttribute(
      "href",
      "/dispatch?from=2027-10-29",
    );
    const training = page.getByRole("listitem").filter({ hasText: "Mon 15 Nov 2027 · Every city · Staff training" });
    await expect(training).toContainText(settingsCopy.blackouts.unrecorded);
    await expect(training).not.toContainText("still booked");
    await expect(training.getByRole("link", { name: /on the board/ })).toHaveCount(0);
  });

  test("blacks out the days from the first to the last, with the reason, and shows the list the API answers", async ({
    page,
  }) => {
    const christmas = {
      date: "2027-12-24",
      city: null,
      reason: "Christmas",
      set_by: "ops@maneman.in",
      set_at: "2027-09-21T06:00:00.000Z",
      booked: 0,
    };
    const added = { ...BLACKOUTS, blackouts: [...BLACKOUTS.blackouts, christmas] };
    const days = changedBy(BLACKOUTS, added);
    await open(page, "/settings/closed-days", { "GET /api/blackouts": days.read, "POST /api/blackouts": days.write });
    const form = await closeDays(page);
    await form.getByLabel(settingsCopy.blackouts.from, { exact: true }).fill("2027-12-24");
    await form.getByLabel(settingsCopy.blackouts.to, { exact: true }).fill("2027-12-24");
    await form.getByLabel(settingsCopy.blackouts.reason).fill("  Christmas ");
    const request = posted(page, "/api/blackouts");
    await form.getByRole("button", { name: settingsCopy.blackouts.add, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({ from: "2027-12-24", to: "2027-12-24", reason: "Christmas" });
    await expect(form).toHaveCount(0);
    await expect(
      page.getByRole("listitem").filter({ hasText: "Fri 24 Dec 2027 · Every city · Christmas" }),
    ).toBeVisible();
  });

  test("closes the days in one city alone, and names it", async ({ page }) => {
    const holi = {
      date: "2028-03-10",
      city: "Gurgaon",
      reason: "Holi",
      set_by: "ops@maneman.in",
      set_at: "2027-09-21T06:00:00.000Z",
      booked: 0,
    };
    const days = changedBy(BLACKOUTS, { ...BLACKOUTS, blackouts: [...BLACKOUTS.blackouts, holi] });
    await open(page, "/settings/closed-days", { "GET /api/blackouts": days.read, "POST /api/blackouts": days.write });
    const form = await closeDays(page);
    await form.getByLabel(settingsCopy.blackouts.from, { exact: true }).fill("2028-03-10");
    await form.getByLabel(settingsCopy.blackouts.to, { exact: true }).fill("2028-03-10");
    await form.getByLabel(opsCopy.areas.add.city).selectOption("Gurgaon");
    await form.getByLabel(settingsCopy.blackouts.reason).fill("Holi");
    const request = posted(page, "/api/blackouts");
    await form.getByRole("button", { name: settingsCopy.blackouts.add, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({
      from: "2028-03-10",
      to: "2028-03-10",
      city: "Gurgaon",
      reason: "Holi",
    });
    await expect(page.getByRole("listitem").filter({ hasText: "Fri 10 Mar 2028 · Gurgaon · Holi" })).toBeVisible();
  });

  test("counts the visits the days would strand beneath the boxes, before they are closed", async ({ page }) => {
    await open(page, "/settings/closed-days", { "GET /api/blackouts/booked": json({ booked: 2 }) });
    const form = await closeDays(page);
    await form.getByLabel(settingsCopy.blackouts.from, { exact: true }).fill("2027-10-29");
    await expect(form.getByText(settingsCopy.blackouts.stranded(2))).toHaveCount(0);
    await form.getByLabel(settingsCopy.blackouts.to, { exact: true }).fill("2027-10-30");
    await expect(form.getByText(settingsCopy.blackouts.stranded(2))).toBeVisible();
  });

  test("says why the API refused the days, of the box it refused", async ({ page }) => {
    await open(page, "/settings/closed-days", { "POST /api/blackouts": fails(400, "invalid_request", ["to"]) });
    const form = await closeDays(page);
    await form.getByLabel(settingsCopy.blackouts.from, { exact: true }).fill("2027-10-01");
    await form.getByLabel(settingsCopy.blackouts.to, { exact: true }).fill("2027-12-01");
    await form.getByLabel(settingsCopy.blackouts.reason).fill("Too long");
    await form.getByRole("button", { name: settingsCopy.blackouts.add, exact: true }).click();
    await expect(form.getByRole("alert")).toHaveText(settingsCopy.blackouts.errors.to);
  });

  // Review of #145, item 7: a run named only its first day's setter.
  test("names who added each run, keeping apart days added by someone else", async ({ page }) => {
    const later = {
      date: "2027-10-31",
      city: null,
      reason: "Diwali",
      set_by: "owner@maneman.in",
      set_at: "2027-09-21T06:00:00.000Z",
      booked: 0,
    };
    const split = {
      ...BLACKOUTS,
      blackouts: [...BLACKOUTS.blackouts.slice(0, 2), later, ...BLACKOUTS.blackouts.slice(2)],
    };
    await open(page, "/settings/closed-days", { "GET /api/blackouts": json(split) });
    await expect(
      page.getByRole("listitem").filter({ hasText: "29 to 30 Oct 2027 · Every city · Diwali" }),
    ).toContainText("Closed by ops@maneman.in on 20 Sep 2027");
    await expect(page.getByRole("listitem").filter({ hasText: "Sun 31 Oct 2027 · Every city · Diwali" })).toContainText(
      "Closed by owner@maneman.in on 21 Sep 2027",
    );
  });

  test("offers a run of days again, the whole run once asked", async ({ page }) => {
    const left = { ...BLACKOUTS, blackouts: BLACKOUTS.blackouts.slice(2) };
    const days = changedBy(BLACKOUTS, left);
    await open(page, "/settings/closed-days", {
      "GET /api/blackouts": days.read,
      "POST /api/blackouts/remove": days.write,
    });
    const request = posted(page, "/api/blackouts/remove");
    await page.getByRole("button", { name: "Reopen 29 to 30 Oct 2027" }).click();
    await expect(page.getByText("Reopen 29 to 30 Oct 2027?")).toBeVisible();
    await page.getByRole("button", { name: settingsCopy.blackouts.reopening.confirm, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({ from: "2027-10-29", to: "2027-10-30" });
    await expect(page.getByRole("listitem").filter({ hasText: "Diwali" })).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: "Staff training" })).toBeVisible();
  });
});
