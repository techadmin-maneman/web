import { expect, randomMobile, test } from "../support.ts";
import { holdOpen } from "./one-tap.ts";
import { CODE } from "./signed-in.ts";
import { loggedIn, typesNewNumber } from "./profile-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { EDITING, SAID } from "../../packages/ui/words.ts";
import { CLIENT_WORDS } from "../../packages/web-kit/client-words.ts";
import { GRIEVANCE_ANSWERED_WITHIN_DAYS } from "../../src/policy/grievances.ts";

test("lists the four consents off, and switches one on with its date and off again", async ({ page }) => {
  await loggedIn(page, "privacy");
  // The four consents, and beneath them the app's usage line (the test below).
  const switches = page.getByRole("switch");
  await expect(switches).toHaveCount(5);
  // Every visit is photographed for the client's record: a line, not a switch.
  await expect(page.getByText(appCopy.profile.visitPhotos)).toBeVisible();
  for (const name of [
    "On invite cards I send",
    "In Mane Man marketing",
    "About my visits and issues",
    "About new services and cities",
  ]) {
    await expect(page.getByRole("switch", { name })).toHaveAttribute("aria-checked", "false");
  }
  // Each stands on its row's middle.
  const off = await switches.evaluateAll((all) =>
    all.map((each) => {
      const [own, row] = [each, each.closest("li") ?? each].map((part) => part.getBoundingClientRect());
      return own === undefined || row === undefined ? NaN : Math.abs(own.y + own.height / 2 - row.y - row.height / 2);
    }),
  );
  expect(Math.max(...off)).toBeLessThanOrEqual(1);
  // Visit messages off, the client is told what that means.
  const visitsOff = page.getByText(appCopy.profile.visitsOff);
  await expect(visitsOff).toBeVisible();

  const visits = page.getByRole("switch", { name: appCopy.profile.purposes.whatsapp_visits });
  const switched = page.waitForRequest("**/api/consents/whatsapp_visits");
  await visits.click();
  await expect(visits).toHaveAttribute("aria-checked", "true");
  await expect(visitsOff).toHaveCount(0);
  // Kept as given in the profile (docs/decisions/0094-where-a-consent-was-given.md).
  expect((await switched).postDataJSON()).toEqual({ granted: true, source: "app_profile" });
  await expect(page.getByText(/Given \d{1,2}\s[A-Z][a-z]{2}\s\d{4}$/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("switch", { name: appCopy.profile.purposes.whatsapp_visits })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("switch", { name: appCopy.profile.purposes.whatsapp_visits }).click();
  await expect(page.getByRole("switch", { name: appCopy.profile.purposes.whatsapp_visits })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(visitsOff).toBeVisible();
});

test("measures the app's use until the client turns it off, and keeps it off", async ({ page }) => {
  await loggedIn(page, "privacy");
  const usage = page.getByRole("switch", { name: appCopy.profile.usage.name });
  await expect(page.getByRole("heading", { name: appCopy.profile.usage.group })).toBeVisible();
  await expect(page.getByText(appCopy.profile.usage.note)).toBeVisible();
  await expect(usage).toHaveAttribute("aria-checked", "true");

  // Answered, not only sent: the switch shows off from the press, and the page is loaded again next.
  const switched = page.waitForResponse("**/api/me/usage-measurement");
  await usage.click();
  expect((await switched).request().postDataJSON()).toEqual({ measured: false });
  await expect(usage).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(page.getByRole("switch", { name: appCopy.profile.usage.name })).toHaveAttribute("aria-checked", "false");

  await page.getByRole("switch", { name: appCopy.profile.usage.name }).click();
  await expect(page.getByRole("switch", { name: appCopy.profile.usage.name })).toHaveAttribute("aria-checked", "true");
});

// It showed five lines; one now says it, the naming among it, with the rest of the notice a tap away.
test("shows the referral card’s line, which names the referrer, before that consent can be switched on", async ({
  page,
}) => {
  await loggedIn(page, "privacy");
  const cards = page.getByRole("switch", { name: appCopy.profile.purposes.photos_referral_cards });
  await cards.click();
  await expect(page.getByText(appCopy.profile.referralCards.line)).toBeVisible();
  await expect(page.getByRole("link", { name: CLIENT_WORDS.noticeMore }).last()).toHaveAttribute(
    "href",
    /\/notices#photos$/,
  );
  await page.getByRole("button", { name: appCopy.profile.referralCards.cancel }).click();
  await expect(cards).toHaveAttribute("aria-checked", "false");

  await cards.click();
  await page.getByRole("button", { name: appCopy.profile.referralCards.confirm }).click();
  await expect(cards).toHaveAttribute("aria-checked", "true");
});

test("changes the number: a code to each, then it waits for us", async ({ page }) => {
  await loggedIn(page, "account");
  // Nothing to type in until a button is pressed.
  await expect(page.getByRole("textbox")).toHaveCount(0);
  const sheet = await typesNewNumber(page, randomMobile());
  await sheet.getByRole("button", { name: appCopy.profile.change.start }).click();
  await expect(sheet.getByLabel(appCopy.profile.change.oldCode)).toBeVisible();
  // Left at its codes, the card says where they went, and opens on them again.
  await sheet.getByRole("button", { name: EDITING.cancel }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText(appCopy.profile.change.oldCode)).toBeVisible();
  await page.getByRole("button", { name: appCopy.profile.change.check }).click();
  await sheet.getByLabel(appCopy.profile.change.oldCode).fill(CODE);
  await sheet.getByLabel(/^Code sent to \+91\s/).fill(CODE);
  await sheet.getByRole("button", { name: appCopy.profile.change.check }).click();
  await expect(sheet).toHaveCount(0);
  const waiting = page.getByText(/^We’ll confirm \+91\s\d{2}xxx\sx\d{4}\swith you first\.$/);
  await expect(waiting).toBeVisible();

  // Until we decide it, the client can take it back, and start afresh.
  await page.getByRole("button", { name: appCopy.profile.change.withdraw }).click();
  await expect(page.getByRole("button", { name: appCopy.profile.change.start })).toBeVisible();
  await expect(waiting).toHaveCount(0);

  // At once, with Undo, which puts back the change with both its codes accepted.
  await expect(page.getByText(appCopy.profile.change.withdrawn)).toBeVisible();
  await page.getByRole("button", { name: SAID.undo }).click();
  await expect(waiting).toBeVisible();
  await expect(page.getByText(appCopy.profile.change.withdrawn)).toHaveCount(0);
});

test("a wrong code of a number change is said beneath its own boxes, until it is typed again", async ({ page }) => {
  await loggedIn(page, "account");
  const sheet = await typesNewNumber(page, randomMobile());
  await sheet.getByRole("button", { name: appCopy.profile.change.start }).click();
  const old = sheet.getByLabel(appCopy.profile.change.oldCode);
  const fresh = sheet.getByLabel(/^Code sent to \+91\s/);
  await old.fill("135791");
  const check = sheet.getByRole("button", { name: appCopy.profile.change.check });
  await check.click();

  const wrong = appCopy.login.code.mismatch(4);
  await expect(page.getByRole("alert")).toHaveText(wrong);
  await expect(old).toHaveAccessibleDescription(wrong);
  await expect(old).toHaveAttribute("aria-invalid", "true");
  await expect(fresh).not.toHaveAttribute("aria-invalid", "true");
  const label = sheet.getByText(appCopy.profile.change.oldCode, { exact: true });
  const ink = await label.evaluate((words) => getComputedStyle(words).color);

  await old.click({ position: { x: 5, y: 20 } });
  await page.keyboard.type("2");
  await expect(old).toHaveValue("2");
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Right, the other still to come: accepted, under its label as it was. One press has one spinner.
  await old.fill(CODE);
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route("**/api/number-change/verify", async (route) => {
    await held;
    await route.continue();
  });
  await check.click();
  // No way out of the sheet meanwhile.
  await expect(sheet.getByRole("button", { name: EDITING.cancel })).toHaveAttribute("data-settling");
  await expect(page.locator("button[aria-busy='true']")).toHaveCount(1);
  answer(undefined);
  await expect(page.getByText(appCopy.profile.change.proven)).toBeVisible();
  await expect(label).toHaveCSS("color", ink);
});

// A switch the API did not answer stays as it was, and says so: a switch that looks off while the consent stands
// would tell the client something untrue about their data.
test("a consent that did not go through says so, and the switch stays as it was", async ({ page }) => {
  await loggedIn(page, "privacy");
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route("**/api/consents/*", async (route) => {
    await held;
    await route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "test" } } });
  });
  const visits = page.getByRole("switch", { name: appCopy.profile.purposes.whatsapp_visits });
  await visits.click();
  await expect(visits).toHaveAttribute("aria-busy", "true");
  answer(undefined);
  await expect(page.getByRole("alert")).toHaveText(appCopy.profile.switchFailed);
  await expect(visits).toHaveAttribute("aria-checked", "false");
});

test("a usage switch that did not go through says so, and stays as it was", async ({ page }) => {
  await loggedIn(page, "privacy");
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route("**/api/me/usage-measurement", async (route) => {
    await held;
    await route.abort();
  });
  const usage = page.getByRole("switch", { name: appCopy.profile.usage.name });
  await usage.click();
  await expect(usage).toHaveAttribute("aria-busy", "true");
  answer(undefined);
  await expect(page.getByRole("alert")).toHaveText(appCopy.profile.switchFailed);
  await expect(usage).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(appCopy.profile.usage.note)).toBeVisible();
});

test("a deletion request that did not go through says so, and asks again", async ({ page }) => {
  await loggedIn(page, "account");
  await page.route("**/api/deletion-request", (route) =>
    route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "test" } } }),
  );
  await page.getByRole("button", { name: appCopy.profile.deletion.request }).click();
  await page.getByRole("button", { name: appCopy.profile.deletion.yes }).click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.profile.deletion.failed);
  await expect(page.getByRole("button", { name: appCopy.profile.deletion.yes })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Deletion requested" })).toHaveCount(0);
});

test("starts one number change, and checks the codes once, however often each is tapped", async ({ page }) => {
  await loggedIn(page, "account");
  const sheet = await typesNewNumber(page, randomMobile());

  // Starting again withdraws the request just made and sends a fresh pair: four codes for one intent.
  const starts = await holdOpen(page, "**/api/number-change");
  const start = sheet.getByRole("button", { name: appCopy.profile.change.start });
  await start.click();
  const startBusy = await start.getAttribute("aria-busy");
  // Forced, because the tap this guards against is one the client makes whether it is taken or not.
  await start.click({ force: true });
  await expect(sheet.getByLabel(appCopy.profile.change.oldCode)).toBeVisible();

  await sheet.getByLabel(appCopy.profile.change.oldCode).fill(CODE);
  await sheet.getByLabel(/^Code sent to \+91\s/).fill(CODE);
  // One tap checks both numbers, one after the other, so two requests are one intent and four are two.
  const checks = await holdOpen(page, "**/api/number-change/verify");
  const check = sheet.getByRole("button", { name: appCopy.profile.change.check });
  await check.click();
  const checkBusy = await check.getAttribute("aria-busy");
  await check.click({ force: true });
  // Both numbers checked: a second pair, tapped the same second, was let go with the first (e2e/app/one-tap.ts).
  await expect(page.getByText(/^We’ll confirm \+91\s/)).toBeVisible({ timeout: 15_000 });

  expect({ starts: starts.asked(), checks: checks.asked(), startBusy, checkBusy }).toEqual({
    starts: 1,
    checks: 2,
    startBusy: "true",
    checkBusy: "true",
  });
});

test("saves the address once when Save is tapped twice", async ({ page }) => {
  // The narrowest phone, where the spinner takes a line above the words.
  await page.setViewportSize({ width: 320, height: 640 });
  await loggedIn(page, "address");
  const search = page.getByRole("combobox", { name: appCopy.profile.form.building.label });
  await search.fill("Sunrise");
  await page.getByRole("option").first().click();
  await page.getByLabel(appCopy.profile.form.flat).fill("Flat 1203");
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 65");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("122018");

  // A second save sends the search's session token again, and Google bills a second Place Details
  // resolution against a session that was meant to close once (ADR 0054).
  const held = await holdOpen(page, "**/api/profile/address");
  const save = page.getByRole("button", { name: appCopy.profile.form.save });
  const height = async () => (await save.boundingBox())?.height;
  const rests = await height();
  await save.click();
  const busy = await save.getAttribute("aria-busy");
  await expect(save.locator("[class*=spinner]")).toBeVisible();
  expect(await height()).toBe(rests);
  await save.click({ force: true });

  await expect(page.getByText("Flat 1203, Sunrise Greens, Sector 65, Gurgaon 122018")).toBeVisible();
  expect({ asked: held.asked(), busy }).toEqual({ asked: 1, busy: "true" });
});

test("raises one grievance when Send is tapped twice", async ({ page }) => {
  await loggedIn(page, "account");
  await page.getByRole("button", { name: appCopy.profile.data.raise }).click();
  await page.getByRole("textbox", { name: appCopy.profile.data.field }).fill("Please explain who sees my photographs.");

  // Every grievance ops see carries its own answer-time clock, so two rows would be one client's
  // one concern counted twice against a regulated 30 days (docs/decisions/0049-dpdp.md).
  const held = await holdOpen(page, "**/api/grievances");
  const send = page.getByRole("button", { name: appCopy.profile.data.send });
  await send.click();
  const busy = await send.getAttribute("aria-busy");
  await send.click({ force: true });

  await expect(page.getByText(appCopy.profile.data.sent(GRIEVANCE_ANSWERED_WITHIN_DAYS))).toBeVisible();
  expect({ asked: held.asked(), busy }).toEqual({ asked: 1, busy: "true" });
});

test("refuses the client’s own number as the new one", async ({ page }) => {
  const mobile = await loggedIn(page, "account");
  const sheet = await typesNewNumber(page, mobile);
  await sheet.getByRole("button", { name: appCopy.profile.change.start }).click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.profile.change.invalid);
});
