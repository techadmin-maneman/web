// PostHog on the site (site/src/lib/usage.ts): what reaches it as a visitor books, and nothing at all once they
// decline, at once, on the next page and in their other tabs. A booking never waits on it, and /stop never loads it.
// PostHog starts once the page has settled (packages/web-kit/usage.ts), so each test that needs it waits for it; the
// page tells its first view sooner, so a visitor who leaves before then is counted too.

import type { Page, Request } from "@playwright/test";
import { keptWhole } from "../packages/web-kit/kept-whole.ts";
import { USAGE_SETTLE_MS } from "../packages/web-kit/usage.ts";
import { usageChunkOf } from "../packages/web-kit/usage-chunk.ts";
import { referral } from "../site/src/content/referral.ts";
import { booking, consentBar, numberCode } from "../site/src/content/site.ts";
import {
  bookServed,
  checkPincode,
  fillAndBook,
  leaveDetails,
  mockApi,
  PERSON_KEY,
  SERVED,
  toAddress,
  UNSERVED,
} from "./book-fixtures.ts";
import {
  digitsAlone,
  expect,
  expectNoPictureRecorded,
  expectNothingPersonalSent,
  NUMBER_CODE,
  recordedOnward,
  recordedThrough,
  test,
  usageEvents,
  usageTraffic,
  visit,
  type UsageCall,
} from "./support.ts";

// Nothing is kept from the cookie bar: PostHog runs until the visitor declines.
test.use({ consentBarAsks: true });
// Each waits out the page settling, and a quiet spell to prove nothing is sent.
test.describe.configure({ timeout: 60_000 });

/** What the visitor typed, and what the page says back to them, that is theirs. */
const PERSONAL = [
  "Test Visitor",
  "9810000000",
  "98100 00000",
  "Flat 402",
  "Palm Grove Society",
  SERVED.area,
  // The pincode field's own example names the same one.
  digitsAlone(SERVED.pincode, referral.pincode.placeholder),
];

/** Longer than PostHog gathers events, or a recording, before it sends them. */
const FLUSH_MS = 4_000;

/** Long enough for PostHog to have started, had the page started it. */
const STARTED_MS = USAGE_SETTLE_MS + 3_000 + FLUSH_MS;

const CODE_CHECK = "**/api/number-code/verify";

/** Where the site keeps the visitor's answer to the cookie bar (site/src/lib/analytics.ts). */
const CONSENT_KEY = "mm-ad-consent";

/** The page opens with the visitor's answer already given, so the bar covers nothing. */
const answered = (page: Page) =>
  page.addInitScript((key) => {
    localStorage.setItem(key, "granted");
  }, CONSENT_KEY);

const names = (traffic: readonly UsageCall[]) => usageEvents(traffic).map(({ event }) => event);

const decline = (page: Page) =>
  page.getByRole("region", { name: consentBar.label }).getByRole("button", { name: consentBar.decline }).click();

/** What PostHog would hear of: a click, and a scroll that a recording keeps; then long enough for it to be sent. */
async function doSomething(page: Page): Promise<void> {
  await page.getByRole("heading", { level: 1 }).click();
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(FLUSH_MS);
}

/** PostHog is running on the page: a scroll is recorded and sent. It holds a recording until the visitor first acts. */
async function expectHeard(page: Page, traffic: readonly UsageCall[]): Promise<void> {
  const before = await page.evaluate(() => Date.now());
  await page.mouse.wheel(0, 600);
  await expect.poll(() => sentSince(traffic, before).length, { timeout: 15_000 }).toBeGreaterThan(0);
}

/** A recording's batch: the changes to the page, each with when it happened. */
type Snapshots = { properties: { $snapshot_data: { type: number; timestamp: number }[] } }[];

/** What PostHog was sent that happened at `at` or after, by the page's clock: events by name, and recorded changes. */
function sentSince(traffic: readonly UsageCall[], at: number): unknown[] {
  const events = usageEvents(traffic).filter(({ timestamp }) => {
    expect(Date.parse(timestamp), "an event's time").not.toBeNaN();
    return Date.parse(timestamp) >= at;
  });
  const changes = traffic
    .filter(({ path }) => path === "/s/")
    .flatMap(({ body }) => (JSON.parse(body) as Snapshots).flatMap(({ properties }) => properties.$snapshot_data))
    .filter(({ timestamp }) => timestamp >= at);
  return [...events.map(({ event }) => event), ...changes];
}

/** The visit booked, as the page restates it. */
const BOOKED_HEADING = { level: 1, name: "Friday 25 September, 9:00 am–12:00 pm" } as const;

/** Books on /book from its first step, once PostHog has started or tried to (`started`). */
async function bookOnce(page: Page, started: (request: Request) => boolean): Promise<void> {
  const tried = page.waitForRequest(started, { timeout: STARTED_MS });
  await visit(page, "/book");
  await tried;
  // The number is proved at the first step, then the area asked (ADR 0363).
  await leaveDetails(page);
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);
  await toAddress(page);
  await fillAndBook(page);
  await expect(page.getByRole("heading", BOOKED_HEADING)).toBeVisible();
}

const isUsage = (request: Request) => new URL(request.url()).pathname.startsWith("/api/usage/");
/** PostHog asking for its settings, which it does as it starts; the page's first view asks for nothing. */
const isStarting = (request: Request) => new URL(request.url()).pathname.startsWith("/api/usage/array/");
const isLibrary = (request: Request) => usageChunkOf(new URL(request.url()).pathname)?.name === "usage-library";

/** PostHog itself running on the page, its settings read: asked for before the page opens. */
const running = (page: Page) =>
  page.waitForResponse((response) => isStarting(response.request()), { timeout: STARTED_MS });

// Most who come from an ad leave within seconds, before PostHog has started: each was in our own records and not in
// PostHog's (docs/posthog/DESIGN.md, 5.2).
test("a visitor who leaves before PostHog arrives is counted", async ({ page }) => {
  await answered(page);
  const traffic = usageTraffic(page);
  const fetched: string[] = [];
  page.on("request", (request) => {
    const chunk = usageChunkOf(new URL(request.url()).pathname);
    if (chunk !== null) fetched.push(chunk.name);
  });
  const told = page.waitForRequest(isUsage, { timeout: STARTED_MS });
  await page.goto("/areas/gurgaon?utm_source=meta&utm_medium=cpc&fbclid=IwAR_click");
  await told;
  await page.goto("about:blank");

  expect(fetched).toEqual(["usage-first-view"]);
  const events = usageEvents(traffic);
  expect(events.map(({ event }) => event)).toEqual(["$pageview"]);
  expect(events[0]?.properties).toMatchObject({
    $pathname: "/areas/gurgaon",
    utm_source: "meta",
    utm_medium: "cpc",
    $process_person_profile: false,
  });
  expectNothingPersonalSent(traffic, ["IwAR_click"]);
});

test("a visitor who stays is counted once, and PostHog goes on as the same visitor in the same session", async ({
  page,
}) => {
  await answered(page);
  const traffic = usageTraffic(page);
  const ran = running(page);
  await page.goto("/");
  await ran;
  await expectHeard(page, traffic);

  expect(names(traffic).filter((name) => name === "$pageview")).toHaveLength(1);
  // The first view is the page's own, and the recording PostHog's.
  const recorded = traffic
    .filter(({ path }) => path === "/s/")
    .flatMap(({ body }) => JSON.parse(body) as { properties: Record<string, unknown> }[]);
  expect(recorded.length).toBeGreaterThan(0);
  const who = [...usageEvents(traffic), ...recorded].map(
    ({ properties }) => `${String(properties.distinct_id)} ${String(properties.$session_id)}`,
  );
  expect(new Set(who).size).toBe(1);
});

test("each step of /book reaches PostHog with nothing personal", async ({ page }) => {
  await answered(page);
  const traffic = usageTraffic(page);
  await mockApi(page);
  await bookOnce(page, isStarting);

  const steps = () =>
    usageEvents(traffic)
      .filter(({ event }) => event === "booking_step")
      .map(({ properties }) => [properties.step, properties.served]);
  await expect.poll(steps).toEqual([
    ["form", true],
    ["address", true],
    ["done", true],
  ]);
  const sent = usageEvents(traffic);
  expect(sent.find(({ event }) => event === "generate_lead")?.properties).toMatchObject({ page: "book" });
  const confirmed = sent.find(({ event }) => event === "booking_confirmed")?.properties ?? {};
  expect(confirmed).toMatchObject({ page: "book", state: "booked", window: "morning" });
  expect(confirmed).not.toHaveProperty("area");
  // The code proved the number, so the visitor is joined to the key the booking answered with, which names nobody.
  const identified = () => usageEvents(traffic).find(({ event }) => event === "$identify")?.properties.distinct_id;
  await expect.poll(identified).toBe(PERSON_KEY);

  // Recorded to the end: the booked page's own heading, which holds nothing of theirs, has been sent, as drawn.
  await recordedThrough(page, traffic, keptWhole("25 September"));
  expectNothingPersonalSent(traffic, PERSONAL);
  expectNoPictureRecorded(traffic);
});

// A city page's hero is /book's first step: the number it shows back at the code, and the area it answers with, are kept
// out of its recording as /book keeps them.
test("each step of a city page's hero reaches PostHog with nothing personal", async ({ page }) => {
  await answered(page);
  const traffic = usageTraffic(page);
  await mockApi(page);
  await page.route(CODE_CHECK, (route) => route.fulfill({ json: { verified: true, person_key: PERSON_KEY } }));
  const tried = page.waitForRequest(isStarting, { timeout: STARTED_MS });
  // Islands further down wake only once scrolled to: the hero's is the one this needs.
  await page.goto("/areas/gurgaon");
  const hero = page.locator("[data-section=hero]");
  await hero.locator("astro-island:not([ssr])").waitFor({ state: "attached" });
  await tried;
  const press = (name: string) => hero.getByRole("button", { name, exact: true }).click();

  await hero.getByLabel(referral.form.name).fill("Test Visitor");
  await press(booking.next);
  await hero.getByLabel(referral.form.mobile).fill("9810000000");
  await press(booking.next);
  await expect(hero.getByLabel(numberCode.label)).toBeVisible();
  // Recorded while the code shows the number back.
  await recordedThrough(page, traffic, booking.changeYou);
  await hero.getByLabel(numberCode.label).fill(NUMBER_CODE);
  await press(booking.confirmNumber);
  // The code joins them to their key here too, so one who stops at the pincode is known (ADR 0390).
  const identified = () => usageEvents(traffic).find(({ event }) => event === "$identify")?.properties.distinct_id;
  await expect.poll(identified, { timeout: 15_000 }).toBe(PERSON_KEY);
  await hero.getByLabel(referral.pincode.title).fill(SERVED.pincode);
  await press(referral.pincode.check);
  await expect(hero.getByRole("button", { name: booking.start })).toBeVisible();
  await recordedOnward(page, traffic);
  expectNothingPersonalSent(traffic, PERSONAL);

  // Book goes on at /book. The hero's lead leaves with the page, by beacon, which a test cannot see: test/dom's
  // site-usage test holds what PostHog is told of it.
  await press(booking.start);
  await page.waitForURL(/\/book/);
  expectNothingPersonalSent(traffic, PERSONAL);
  expectNoPictureRecorded(traffic);
});

// Book, once the code proved the number and the area is served: the visitor is joined to their key before the visit is
// booked, so one who leaves at the visit's step is still known (docs/decisions/0365-posthog.md).
test("a proved number in an area we serve is joined to its key before anything is booked", async ({ page }) => {
  await answered(page);
  const traffic = usageTraffic(page);
  await mockApi(page);
  const tried = page.waitForRequest(isStarting, { timeout: STARTED_MS });
  await visit(page, "/book");
  await tried;
  await leaveDetails(page);
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);

  const identified = () => usageEvents(traffic).find(({ event }) => event === "$identify")?.properties.distinct_id;
  await expect.poll(identified, { timeout: 15_000 }).toBe(PERSON_KEY);
});

// The code itself joins them, so one who stops at the pincode is still known (docs/decisions/0390-a-clients-name-and-
// number-in-posthog.md).
test("a proved number is joined to its key before any pincode", async ({ page }) => {
  const traffic = usageTraffic(page);
  await mockApi(page);
  await page.route(CODE_CHECK, (route) => route.fulfill({ json: { verified: true, person_key: PERSON_KEY } }));
  await visit(page, "/book");
  const checked = page.waitForRequest(CODE_CHECK);
  await leaveDetails(page);

  const sent: unknown = (await checked).postDataJSON();
  expect(sent).toMatchObject({ mobile: "9810000000" });
  expect(sent).not.toHaveProperty("measured");
  const identified = () => usageEvents(traffic).find(({ event }) => event === "$identify")?.properties.distinct_id;
  await expect.poll(identified, { timeout: STARTED_MS }).toBe(PERSON_KEY);
  expectNothingPersonalSent(traffic, PERSONAL);
});

test("a visitor who declined cookies is asked no key with their code", async ({ page }) => {
  const traffic = usageTraffic(page);
  await mockApi(page);
  await visit(page, "/book");
  await decline(page);
  const declinedAt = await page.evaluate(() => Date.now());
  const checked = page.waitForRequest(CODE_CHECK);
  await leaveDetails(page);

  // The lead is marked as proved either way (ADR 0391), so the number goes, with word that they may not be measured.
  expect((await checked).postDataJSON()).toMatchObject({ mobile: "9810000000", measured: false });
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);
  expect(sentSince(traffic, declinedAt)).toEqual([]);
});

// PostHog keeps whom it knows in the browser's storage, apart from the key the site keeps: a Decline lets go of both,
// or an Accept later, on any page, would measure the client under a key that may no longer be measured.
test("a Decline after a proved number leaves the key nowhere in the browser", async ({ page }) => {
  const traffic = usageTraffic(page);
  await mockApi(page);
  await visit(page, "/book");
  await leaveDetails(page);
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);
  const identified = () => usageEvents(traffic).find(({ event }) => event === "$identify")?.properties.distinct_id;
  await expect.poll(identified, { timeout: STARTED_MS }).toBe(PERSON_KEY);

  await decline(page);
  const stored = () =>
    page.evaluate(() =>
      [localStorage, sessionStorage]
        .flatMap((storage) => Object.keys(storage).map((key) => storage.getItem(key) ?? ""))
        .join("\n"),
    );
  expect(await stored()).not.toContain(PERSON_KEY);
});

// The site's local server passes /api/* on as Cloudflare does in front of it, so PostHog's calls are answered by the
// stand-in here as by PostHog there, and not refused on the way.
test("PostHog's calls from the site's own pages are taken", async ({ page }) => {
  const answers: number[] = [];
  page.on("response", (response) => {
    if (isUsage(response.request()) && response.request().method() === "POST") answers.push(response.status());
  });
  const traffic = usageTraffic(page);
  const ran = running(page);
  await page.goto("/");
  await ran;
  expect(names(traffic)).toContain("$pageview");
  await expectHeard(page, traffic);
  await expect.poll(() => answers.length).toBeGreaterThan(1);
  expect(new Set(answers)).toEqual(new Set([200]));
});

// A test record, or a client who turned measurement off, presses Book with PostHog running, and the API gives no key:
// whoever PostHog held is let go, and nothing more is sent from the page, whatever the cookie bar was told.
for (const declined of [false, true]) {
  test(`a proved number with no key stops PostHog for the rest of the page${declined ? ", a Decline kept" : ""}`, async ({
    page,
  }) => {
    if (!declined) await answered(page);
    const traffic = usageTraffic(page);
    await mockApi(page);
    await page.route("**/api/lead/served", (route) =>
      route.fulfill({ status: 201, json: { counted: false, person_key: null } }),
    );
    const ran = running(page);
    await visit(page, "/book");
    // PostHog running, not just asked for its settings: the stop then goes to it, not to how it starts.
    await ran;
    if (declined) await decline(page);
    await leaveDetails(page);
    await checkPincode(page, SERVED.pincode);
    const served = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/lead/served");
    await bookServed(page);
    await served;
    const proved = await page.evaluate(() => Date.now());
    // A tap and a scroll on the visit's step, which PostHog would hear of. The step is still moving in, so the tap does
    // not wait for it to settle.
    await page.getByText("Step 2 · Your visit").click({ force: true });
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(FLUSH_MS);
    expect(sentSince(traffic, proved)).toEqual([]);
  });
}

// The list's confirmation names the visitor's area and pincode, and the lists offered as they type name where they
// live: each is masked in a recording.
test("the list's confirmation reaches PostHog with nothing of where the visitor lives", async ({ page }) => {
  await answered(page);
  const traffic = usageTraffic(page);
  await mockApi(page);
  const tried = page.waitForRequest(isStarting, { timeout: STARTED_MS });
  await visit(page, "/book");
  await tried;
  await leaveDetails(page);
  await checkPincode(page, UNSERVED.pincode);
  await page.getByText(referral.waitlist.contactConsent.says).click();
  await page.getByText(referral.waitlist.launchAlert.says).click();
  await page.getByRole("button", { name: referral.waitlist.submit }).click();
  await expect(page.getByRole("heading", { name: `You are on the ${UNSERVED.area} list` })).toBeVisible();

  await recordedThrough(page, traffic, referral.listed.label);
  expectNothingPersonalSent(traffic, [...PERSONAL.slice(0, 3), UNSERVED.area, digitsAlone(UNSERVED.pincode)]);
});

test("the areas and buildings offered as a visitor types reach PostHog with nothing of theirs", async ({ page }) => {
  const area = "Quietwater Lane";
  const building = { place_id: "p-1", primary: "Palm Grove Society", secondary: `${area}, Gurgaon` };
  await answered(page);
  const traffic = usageTraffic(page);
  await mockApi(page);
  await page.route("**/api/served-cities", (route) =>
    route.fulfill({
      json: { cities: ["Gurgaon"], areas: { Gurgaon: [area] }, places: [{ name: area, pincode: SERVED.pincode }] },
    }),
  );
  await page.route("**/api/buildings/suggestions", (route) =>
    route.fulfill({ json: { suggestions: [building], attribution: "Google Maps" } }),
  );
  const tried = page.waitForRequest(isStarting, { timeout: STARTED_MS });
  await visit(page, "/book");
  await tried;
  await leaveDetails(page);
  // Recording, before anything is offered.
  await recordedThrough(page, traffic, referral.pincode.label);

  await page.getByRole("combobox", { name: referral.pincode.label }).fill("quietwater");
  await page.getByRole("listbox", { name: referral.pincode.places }).getByRole("option").first().click();
  await bookServed(page);
  await toAddress(page);
  await page.getByRole("combobox", { name: referral.address.building.label }).fill("palm");
  await expect(page.getByRole("option", { name: new RegExp(building.primary) })).toBeVisible();

  await recordedOnward(page, traffic);
  expectNothingPersonalSent(traffic, [...PERSONAL.slice(0, 3), area, building.primary]);
});

test("a Decline stops capture at once and on the next page", async ({ page }) => {
  const traffic = usageTraffic(page);
  const ran = running(page);
  await page.goto("/");
  await ran;
  await expectHeard(page, traffic);

  const reported = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/landings/declined");
  await decline(page);
  await reported;
  const declinedAt = await page.evaluate(() => Date.now());
  await doSomething(page);
  // Nothing was clicked before the Decline, so a click sent is the Decline's own, or one after it.
  expect(names(traffic)).not.toContain("$autocapture");
  expect(sentSince(traffic, declinedAt)).toEqual([]);

  const left = traffic.length;
  await visit(page, "/try");
  await page.waitForTimeout(USAGE_SETTLE_MS);
  await doSomething(page);
  expect(traffic.slice(left)).toEqual([]);
});

test("a Decline in one tab stops another", async ({ page, context }) => {
  const other = await context.newPage();
  const otherTraffic = usageTraffic(other);
  const ran = running(other);
  await other.goto("/");
  await ran;
  await expectHeard(other, otherTraffic);
  // When the other tab hears of the Decline, by its own clock: after the site's own listener, added first, has run.
  await other.evaluate((key) => {
    (window as unknown as { heard: Promise<number> }).heard = new Promise((heard) => {
      addEventListener("storage", (event) => {
        if (event.key === key) heard(Date.now());
      });
    });
  }, CONSENT_KEY);

  await page.goto("/");
  await decline(page);
  const heardAt = await other.evaluate(() => (window as unknown as { heard: Promise<number> }).heard);
  await doSomething(other);
  expect(sentSince(otherTraffic, heardAt)).toEqual([]);
});

const BLOCKED = [
  { what: "PostHog's chunks", pattern: (url: URL) => usageChunkOf(url.pathname) !== null, tried: isLibrary },
  { what: "PostHog's calls", pattern: "**/api/usage/**", tried: isStarting },
] as const;

for (const { what, pattern, tried } of BLOCKED) {
  test(`booking finishes with ${what} blocked`, async ({ page }) => {
    await answered(page);
    await page.route(pattern, (route) => route.abort("blockedbyclient"));
    const reported: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/client-errors") reported.push(request.postData() ?? "");
    });
    const thrown: Error[] = [];
    page.on("pageerror", (error) => thrown.push(error));

    await mockApi(page);
    await bookOnce(page, tried);
    expect(reported).toEqual([]);
    expect(thrown).toEqual([]);
  });
}

test("/stop never loads the usage chunk", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (request) => {
    if (usageChunkOf(new URL(request.url()).pathname) !== null) chunks.push(request.url());
  });
  const traffic = usageTraffic(page);
  await page.goto("/stop#a-stop-token");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(STARTED_MS);
  expect(chunks).toEqual([]);
  expect(traffic).toEqual([]);
});
