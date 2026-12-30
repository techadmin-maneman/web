// Admin › Cities (docs/decisions/0198-cities-as-data.md): our cities with their states, a city added, and its record,
// where each value and each rule it sets for itself changes where it reads (docs/decisions/0212-editing-in-place.md);
// a city's price withdrawn, and a state's GST registration. Every name and number is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, empty, fails, json, SERVICE_AREA, type Answers, type OpsReply } from "./fixtures.ts";
import { areas } from "../../apps/ops/src/content/areas.ts";
import { askedIn, DISMISS, review, SAID } from "../../packages/ui/words.ts";
import { cities as copy } from "../../apps/ops/src/content/cities.ts";
import { deleting, EDITING } from "../../apps/ops/src/content/common.ts";
import { expectTableFits } from "./table-fits.ts";
import { drawerNamed } from "./form-drawer.ts";

const GURGAON = {
  name: "Gurgaon",
  state_code: "HR",
  state: "Haryana",
  zone: "NCR",
  served: true,
  active: true,
  sort: 10,
};
const MUMBAI = {
  name: "Mumbai",
  state_code: "MH",
  state: "Maharashtra",
  zone: null,
  served: false,
  active: true,
  sort: 60,
};

const BOOK = {
  cities: [
    { ...GURGAON, technicians: 2, active_clients: 1240, deletable: false },
    { ...MUMBAI, technicians: 0, active_clients: 0, deletable: true },
  ],
  zones: ["NCR"],
  deletable_zones: [],
  registrations: [],
  rules: [{ city: "Mumbai", rule: "checkin_radius_m", value: 400 }],
  rule_names: ["checkin_radius_m", "reminder_hour"],
  national: { checkin_radius_m: 200, reminder_hour: 18 },
  prices: [
    {
      city: "Mumbai",
      item: "replacement",
      tier: "essential",
      amount_ex_gst: 1_500_000,
      amount: 1_770_000,
      gst_percent: 18,
      valid_from: "2027-01-01",
      in_force: true,
    },
    {
      city: "Mumbai",
      item: "service",
      tier: "standard",
      amount_ex_gst: 400_000,
      amount: 472_000,
      gst_percent: 18,
      valid_from: "2027-10-01",
      in_force: false,
    },
  ],
  today: "2027-09-21",
} satisfies OpsReply<"/api/cities">;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/cities": json(BOOK), ...extra });
  await page.goto("/settings/cities");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const cityRow = (page: Page, name: string) =>
  page.getByRole("region", { name: copy.list.panel }).getByRole("row").filter({ hasText: name });

async function recordOf(page: Page, name: string) {
  await page.getByRole("button", { name: copy.list.open(name) }).click();
  await expect(page.getByRole("dialog", { name })).toBeVisible();
  // Named for the value being changed while its step is open.
  return page.getByRole("dialog");
}

const patched = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "PATCH");

test("lists each city with its state, zone and status, and meets WCAG 2.2 AA", async ({ page }) => {
  await open(page);
  await expect(cityRow(page, "Gurgaon")).toContainText("Haryana (HR)");
  await expect(cityRow(page, "Gurgaon")).toContainText(copy.list.served);
  await expect(cityRow(page, "Mumbai")).toContainText(copy.list.noZone);
  expect(await axeViolations(page)).toEqual([]);
});

// Delhi, Faridabad and Ghaziabad read Served with no active technician working there.
test("counts each city's technicians, and warns of one served with none", async ({ page }) => {
  await open(page, {
    "GET /api/cities": json({
      ...BOOK,
      cities: [
        { ...GURGAON, technicians: 2, active_clients: 1240, deletable: false },
        { ...MUMBAI, name: "Delhi", served: true, technicians: 0, active_clients: 0, deletable: false },
      ],
    }),
  });
  await expect(cityRow(page, "Gurgaon")).toContainText("2");
  await expect(cityRow(page, "Gurgaon")).toContainText("1,240");
  await expect(cityRow(page, "Gurgaon")).not.toContainText(copy.list.noTechnician);
  await expect(cityRow(page, "Delhi")).toContainText(copy.list.noTechnician);
});

test("adds up the cities' technicians and clients beneath their list, on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const cities = [
    { ...GURGAON, technicians: 2, active_clients: 1240, deletable: false },
    { ...MUMBAI, technicians: 3, active_clients: 10, deletable: false },
  ];
  await open(page, { "GET /api/cities": json({ ...BOOK, cities }) });
  const total = page.getByRole("region", { name: copy.list.panel }).locator("tfoot");
  await expect(total).toContainText("1,250");
  await expect(total).toContainText("5");
});

test("adds a city, sending it as typed", async ({ page }) => {
  const added = { ...MUMBAI, name: "Pune", sort: 70 };
  await open(page, { "POST /api/cities": json({ city: added }, 201) });
  await page.getByRole("button", { name: copy.list.add, exact: true }).click();
  const form = page.getByRole("group", { name: copy.form.addTitle, exact: true });
  await form.getByLabel(copy.form.name).fill("Pune");
  await form.getByLabel(copy.form.stateCode).fill("mh");
  await form.getByLabel(copy.form.state, { exact: true }).fill("Maharashtra");
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/cities") && request.method() === "POST");
  await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    name: "Pune",
    state_code: "MH",
    state: "Maharashtra",
    zone: null,
    served: false,
    active: true,
  });
  await expect(page.getByText(copy.form.added)).toBeVisible();
});

test("changes a city's value where it reads, and sends the rest as they stand", async ({ page }) => {
  // Gurgaon here serves no pincode, so switching it off asks nothing first.
  await open(page, {
    "GET /api/service-area": json(SERVICE_AREA),
    "PATCH /api/cities/{name}": json({ city: { ...GURGAON, served: false } }),
  });
  const record = await recordOf(page, "Gurgaon");
  await record.getByRole("button", { name: `${EDITING.change} ${copy.form.served}` }).click();
  await record.getByRole("combobox", { name: copy.form.served }).selectOption(copy.form.no);
  const sent = patched(page, "/api/cities/Gurgaon");
  await record.getByRole("button", { name: EDITING.save }).click();
  expect((await sent).postDataJSON()).toEqual({
    name: "Gurgaon",
    state_code: "HR",
    state: "Haryana",
    zone: "NCR",
    served: false,
    active: true,
  });
});

// Switching Noida off left its pincodes served: switching off now stops them, so the record asks first (ADR 0327).
test("asks before switching off a city with pincodes served, saying what stays booked, then switches it off", async ({
  page,
}) => {
  const served = SERVICE_AREA.pincodes.map((each) => ({ ...each, city: "Gurgaon", served: true }));
  let sent = 0;
  await open(page, {
    "GET /api/service-area": json({ ...SERVICE_AREA, pincodes: served }),
    "GET /api/service-area/stop-impact": json({ visits: 3, clients: 2 }),
    "GET /api/pincode-launches": json({ launches: [] }),
    "PATCH /api/cities/{name}": (route) => {
      sent += 1;
      return json({ city: { ...GURGAON, active: false } })(route);
    },
  });
  const record = await recordOf(page, "Gurgaon");
  await record.getByRole("button", { name: `${EDITING.change} ${copy.form.active}` }).click();
  await record.getByRole("combobox", { name: copy.form.active }).selectOption(copy.form.no);
  await record.getByRole("button", { name: EDITING.save }).click();

  // The row says nothing was saved: the question asks first, what stays booked in its own words.
  const question = `${copy.form.switchOff("Gurgaon", 3)}${areas.served.chosen.stopLeaves(3, 2)}`;
  await expect(record.locator("[data-question]")).toContainText(askedIn(question)[1] ?? question);
  await expect(record.locator("[data-question]")).toContainText(copy.form.staysOff);
  const check = record.getByRole("group", { name: askedIn(question)[0] });
  await expect(record.getByText(EDITING.saved)).toHaveCount(0);
  expect(sent).toBe(0);
  const patch = patched(page, "/api/cities/Gurgaon");
  await check.getByRole("button", { name: review.send }).click();
  expect((await patch).postDataJSON()).toMatchObject({ name: "Gurgaon", served: true, active: false });
  await expect(check).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: copy.form.switchedOff("Gurgaon") })).toBeVisible();
  await expect(record.getByRole("button", { name: `${EDITING.change} ${copy.form.active}` })).toBeFocused();
});

test("asks without the counts where the pincodes cannot be read, and says a refusal as one", async ({ page }) => {
  await open(page, {
    "GET /api/service-area": fails(503, "unavailable"),
    "GET /api/pincode-launches": fails(503, "unavailable"),
    "PATCH /api/cities/{name}": fails(400, "no_service_area"),
  });
  const record = await recordOf(page, "Gurgaon");
  await record.getByRole("button", { name: `${EDITING.change} ${copy.form.served}` }).click();
  await record.getByRole("combobox", { name: copy.form.served }).selectOption(copy.form.no);
  await record.getByRole("button", { name: EDITING.save }).click();
  const check = record.getByRole("group", { name: copy.form.switchOff("Gurgaon", null) });
  await expect(record.locator("[data-question]")).toContainText(copy.form.launches(null));
  await check.getByRole("button", { name: review.send }).click();
  await expect(record.getByRole("alert")).toHaveText(copy.form.errors.no_service_area);
  await expect(check).toBeVisible();
});

// Mumbai was switched off before switching off stopped pincodes, and kept five served.
test("asks of a city already off only about the pincodes it still serves, and says it stopped them", async ({
  page,
}) => {
  const served = SERVICE_AREA.pincodes.map((each) => ({ ...each, city: "Mumbai", served: true }));
  await open(page, {
    "GET /api/service-area": json({ ...SERVICE_AREA, pincodes: served }),
    "GET /api/service-area/stop-impact": json({ visits: 0, clients: 0 }),
    "PATCH /api/cities/{name}": json({ city: MUMBAI }),
  });
  const record = await recordOf(page, "Mumbai");
  const change = record.getByRole("button", { name: `${EDITING.change} ${copy.form.state}`, exact: true });
  const saveState = async () => {
    await change.click();
    await record.getByRole("textbox", { name: copy.form.state }).fill("Maharashtra state");
    await record.getByRole("button", { name: EDITING.save }).click();
  };
  await saveState();
  const question = `${copy.form.stillServed("Mumbai", 3)}${areas.served.chosen.stopLeaves(0, 0)}`;
  const check = record.getByRole("group", { name: askedIn(question)[0] });
  await expect(check).toBeVisible();
  await expect(record.locator("[data-question]")).not.toContainText(copy.form.launches(null));
  await check.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(check).toHaveCount(0);
  await expect(change).toBeFocused();
  // Mumbai was off already: what it did was stop its pincodes.
  await saveState();
  await check.getByRole("button", { name: review.send }).click();
  await expect(page.getByRole("status").filter({ hasText: copy.form.pincodesStopped("Mumbai") })).toBeVisible();
});

test("shows a city’s own rule beside the national one, and gives it back to the national rule once emptied", async ({
  page,
}) => {
  await open(page, { "DELETE /api/cities/{name}/rules/{rule}": empty() });
  const record = await recordOf(page, "Mumbai");
  const radius = record.getByRole("button", { name: `${EDITING.change} ${copy.rules.names.checkin_radius_m}` });
  await expect(radius).toHaveAccessibleDescription(/400 metres/);
  await expect(
    record
      .getByRole("button", { name: `${EDITING.change} ${copy.rules.names.reminder_hour}` })
      .locator("xpath=ancestor::*[@data-roomed][1]"),
  ).toContainText(copy.rules.national("6:00 pm"));

  await radius.click();
  const box = record.getByRole("textbox", { name: copy.rules.names.checkin_radius_m });
  await box.fill("");
  const sent = page.waitForRequest((request) => request.method() === "DELETE");
  await box.press("Enter");
  expect((await sent).url()).toContain("/api/cities/Mumbai/rules/checkin_radius_m");
});

// A city's own figure may not break the national rule it keeps within; the record says which, in a sentence.
for (const [what, held, words] of [
  ["go out after the address unlocks", "address_unlock_hour", copy.rules.conflicts.reminder_hour],
  ["wait for promotional hours to end", "promotion_hours.closes", copy.rules.conflicts.promotion_hours],
] as const) {
  test(`says a city’s reminder time can’t ${what}`, async ({ page }) => {
    await open(page, {
      "PATCH /api/cities/{name}/rules/{rule}": json(
        { error: { code: "figures_conflict", fields: ["reminder_hour", held], request_id: "test" } },
        422,
      ),
    });
    const record = await recordOf(page, "Mumbai");
    await record.getByRole("button", { name: `${EDITING.change} ${copy.rules.names.reminder_hour}` }).click();
    const box = record.getByRole("textbox", { name: copy.rules.names.reminder_hour });
    await box.fill("21");
    await box.press("Enter");
    await expect(page.getByText(words, { exact: true })).toBeVisible();
  });
}

test("opens a city's own price on the GST its kind of thing carries, theirs to change", async ({ page }) => {
  await open(page);
  const prices = page.getByRole("region", { name: copy.prices.panel });
  await prices.getByRole("button", { name: copy.prices.add, exact: true }).click();
  const form = page.getByRole("dialog");
  const gst = form.getByLabel(copy.prices.gst, { exact: true });
  await expect(gst).toHaveValue("5");
  const item = form.getByLabel(copy.prices.item, { exact: true });
  await item.selectOption("hair_system");
  await expect(gst).toHaveValue("18");
  // A rate typed stays, whatever is picked after it.
  await gst.fill("12");
  await item.selectOption("service");
  await expect(gst).toHaveValue("12");
  // None typed is refused beside its box, as is no price, and the next kind's is given for it.
  await gst.fill("");
  await form.getByRole("button", { name: copy.form.add, exact: true }).click();
  await expect(gst).toHaveAccessibleDescription(copy.prices.errors.gst_percent);
  await expect(form.getByLabel(copy.prices.amount, { exact: true })).toHaveAccessibleDescription(
    copy.prices.errors.amount,
  );
  await item.selectOption("hair_system");
  await expect(gst).toHaveValue("18");
});

test("withdraws a city’s price still to come with one press, and Undo puts it back", async ({ page }) => {
  const undo = {
    ...{ item: "service", tier: "standard", amount: 472_000, gst_percent: 18, valid_from: "2027-10-01" },
    before: null,
  };
  const withdrawing = changedBy(BOOK, { ...BOOK, prices: BOOK.prices.slice(0, 1) }, json({ undo }));
  await open(page, {
    "GET /api/cities": withdrawing.read,
    "POST /api/cities/{name}/prices/withdraw": withdrawing.write,
    "POST /api/cities/{name}/prices": json({ price: BOOK.prices[1] }, 201),
  });
  const prices = page.getByRole("region", { name: copy.prices.panel });
  // A replacement's own row is priced by its hair system now (ADR 0348) and read by nothing, so it is not listed or
  // counted: the head counts the one row the table lists.
  await expect(prices.getByRole("row")).toHaveCount(2);
  await expect(prices.getByText("1", { exact: true })).toBeVisible();
  const button = prices.getByRole("button", {
    name: copy.prices.withdrawing.label(copy.prices.items.service, "Mumbai"),
  });
  // The last column of half a page's table is given the least it can take: the button is as wide as its words all the same.
  const spills = await button.evaluate((one) => {
    const words = document.createRange();
    words.selectNodeContents(one);
    const [its, box] = [words.getBoundingClientRect(), one.getBoundingClientRect()];
    return its.left < box.left || its.right > box.right;
  });
  expect(spills, "the button holds its words").toBe(false);
  await button.click();
  await expect(prices.getByText(copy.prices.none)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: SAID.removed })).toBeVisible();
  const back = page.waitForRequest((request) => request.method() === "POST");
  await page.getByRole("button", { name: SAID.undo, exact: true }).click();
  expect((await back).postDataJSON()).toEqual(undo);
});

// A table wider than its panel slides beneath its rows' buttons, which would cover the year a price starts in.
test("keeps the city prices to their panel, a long city’s and a dear one’s too", async ({ page }) => {
  const [, soon] = BOOK.prices;
  const dear = { ...soon, item: "hair_system", tier: "essential", amount: 4_720_000, valid_from: "2027-10-20" };
  const prices = [soon, { ...dear, city: "Navi Mumbai" }, { ...dear, city: "Visakhapatnam" }];
  await open(page, { "GET /api/cities": json({ ...BOOK, prices }) });
  await expectTableFits(page, page.getByRole("region", { name: copy.prices.panel }).getByRole("table"));
});

// A day broken over three lines beside its button is hard to read, and a table past its panel hides the button.
test("keeps each price's day on one line and its table in its panel, beside the zones or beneath them", async ({
  page,
}) => {
  const [, soon] = BOOK.prices;
  const longest = { ...soon, city: "Thiruvananthapuram", valid_from: "2028-12-20" };
  const prices = [
    { ...longest, item: "late_fee_replacement", amount: 1_180_000 },
    { ...longest, city: "Visakhapatnam", item: "hair_system", tier: "essential", amount: 11_800_000 },
  ];
  await open(page, { "GET /api/cities": json({ ...BOOK, prices }) });
  const table = page.getByRole("region", { name: copy.prices.panel }).getByRole("table");
  const wrong: string[] = [];
  for (const width of [2200, 1920, 1760, 1680, 1600, 1480, 1440, 1396, 1280, 1256, 1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table).toBeVisible();
    const { past, lines, split } = await table.evaluate((drawn) => {
      const room = drawn.parentElement ?? drawn;
      const tall = [...drawn.querySelectorAll("tbody tr")].map((row) => {
        const words = document.createRange();
        words.selectNodeContents(row.children[4] ?? row);
        return words.getClientRects().length;
      });
      const [zones, its] = [...document.querySelectorAll("main section")].slice(1, 3);
      const split = zones?.getBoundingClientRect().top === its?.getBoundingClientRect().top;
      return { past: room.scrollWidth - room.clientWidth, lines: Math.max(...tall), split };
    });
    if (past > 0 || lines !== 1)
      wrong.push(`${String(width)}: ${String(past)} px past, ${String(lines)} lines, ${split ? "beside" : "beneath"}`);
  }
  expect(wrong).toEqual([]);
});

// Only NCR came with the migrations, and a city could be put in no other zone.
test("lists each zone with its cities, and adds one as typed", async ({ page }) => {
  await open(page, { "POST /api/zones": json({ zones: ["NCR", "Deccan"] }, 201) });
  await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "NCR" }) })).toContainText(
    "Gurgaon",
  );
  await page.getByRole("button", { name: copy.zones.add }).click();
  const form = page.getByRole("group", { name: copy.zones.add });
  await form.getByLabel(copy.zones.name).fill(" Deccan ");
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/zones") && request.method() === "POST");
  await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ name: "Deccan" });
  await expect(page.getByRole("status").filter({ hasText: copy.zones.added })).toBeVisible();
});

// A zone could be added, never renamed or deleted.
test("renames a zone from its record, and deletes one no city is in, but not one a city is in", async ({ page }) => {
  await open(page, {
    "GET /api/cities": json({ ...BOOK, zones: ["NCR", "Deccan"], deletable_zones: ["Deccan"] }),
    "PATCH /api/zones/{name}": json({ zones: ["NCR", "Western"] }),
    "DELETE /api/zones/{name}": empty(),
  });
  const zones = page.getByRole("region", { name: copy.zones.panel });
  await zones.getByRole("button", { name: "NCR", exact: true }).click();
  const ncr = page.getByRole("dialog", { name: "NCR" });
  await expect(ncr).toContainText(copy.zones.inUse);
  await expect(ncr.getByRole("button", { name: deleting.label("NCR") })).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");

  await zones.getByRole("button", { name: "Deccan", exact: true }).click();
  const deccan = await drawerNamed(page, "Deccan");
  await deccan.getByRole("button", { name: `${EDITING.change} ${copy.zones.name}` }).click();
  await deccan.getByRole("textbox", { name: copy.zones.name }).fill("Western");
  const renamed = page.waitForRequest((request) => request.method() === "PATCH");
  await deccan.getByRole("button", { name: EDITING.save }).click();
  expect((await renamed).url()).toContain("/api/zones/Deccan");
  expect((await renamed).postDataJSON()).toEqual({ name: "Western" });

  // The drawer cannot be left until the change is answered.
  await expect(deccan.getByRole("textbox", { name: copy.zones.name })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await zones.getByRole("button", { name: "Deccan", exact: true }).click();
  const again = page.getByRole("dialog", { name: "Deccan" });
  await again.getByRole("button", { name: deleting.label("Deccan") }).click();
  const deleted = page.waitForRequest(
    (request) => request.method() === "DELETE" && request.url().endsWith("/api/zones/Deccan"),
  );
  await again.getByRole("button", { name: deleting.confirm, exact: true }).click();
  await deleted;
  await expect(page.getByRole("status").filter({ hasText: copy.zones.deleted })).toBeVisible();
});

// A city added by mistake could only be hidden.
test("deletes a city nothing names from its record, and offers no delete on one in use", async ({ page }) => {
  let deleted = false;
  const left = { ...BOOK, cities: BOOK.cities.filter((city) => city.name !== "Mumbai") };
  await open(page, {
    "DELETE /api/cities/Mumbai": (route) => {
      deleted = true;
      return empty()(route);
    },
    "GET /api/cities": (route) => json(deleted ? left : BOOK)(route),
  });
  const gurgaon = await recordOf(page, "Gurgaon");
  await expect(gurgaon.getByRole("button", { name: deleting.label("Gurgaon") })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const mumbai = await recordOf(page, "Mumbai");
  await mumbai.getByRole("button", { name: deleting.label("Mumbai") }).click();
  await mumbai.getByRole("button", { name: deleting.confirm, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: copy.form.deleted })).toBeVisible();
  await expect(cityRow(page, "Mumbai")).toHaveCount(0);
});

test("refuses a zone another goes by, in the form’s own words", async ({ page }) => {
  await open(page, {
    "POST /api/zones": json({ error: { code: "taken", request_id: "test", fields: ["name"] } }, 409),
  });
  await page.getByRole("button", { name: copy.zones.add }).click();
  const form = page.getByRole("group", { name: copy.zones.add });
  await form.getByLabel(copy.zones.name).fill("ncr");
  await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
  await expect(form).toContainText(copy.zones.errors.taken);
});

test("refuses a GSTIN another state has, in the form’s own words", async ({ page }) => {
  await open(page, {
    "POST /api/gst-registrations": json({ error: { code: "taken", request_id: "test" } }, 409),
  });
  await page.getByRole("button", { name: copy.registrations.add }).click();
  const form = page.getByRole("group", { name: copy.registrations.add });
  await form.getByLabel(copy.registrations.stateCode).fill("KA");
  await form.getByLabel(copy.registrations.gstin).fill("29AAACM1234A1Z3");
  await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
  await expect(form.getByRole("alert")).toContainText(copy.registrations.errors.taken);
});

test("keeps the cities to the page on a narrow screen, the state beneath the city's name", async ({ page }) => {
  await open(page);
  await expectTableFits(page, page.getByRole("region", { name: copy.list.panel }).getByRole("table"), { to: 700 });
  await expect(
    cityRow(page, "Gurgaon")
      .getByText(/Haryana/)
      .filter({ visible: true }),
  ).toHaveCount(1);
});
