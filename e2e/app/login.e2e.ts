// The client app's login, against the local mm-api. Locally
// every code is the fixed one (OTP_FIXED_CODE in playwright.config.ts), so the
// tests can log in through the stub messaging provider, and Turnstile is the
// stand-in that e2e/support.ts gives every app test. Numbers are random.

import type { Page } from "@playwright/test";
import { DUMMY_TOKEN, expect, randomMobile, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { PORTS } from "../../scripts/lib/local-stack.ts";
import { CODE } from "./signed-in.ts";
import { bookedNumber } from "./booked-numbers.ts";
import { holdOpen } from "./one-tap.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { formatMobileField } from "../../packages/web-kit/mobile.ts";

const WRONG = "135791";

async function sendCode(page: Page, mobile: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("textbox", { name: appCopy.login.mobile.label }).fill(mobile);
  await page.getByRole("button", { name: appCopy.login.mobile.send }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.title })).toBeVisible();
}

/** The sixth digit sends the code. After a wrong one the client waits for its answer, clears it and types again. */
async function enter(page: Page, code: string): Promise<void> {
  await expect(page.getByRole("button", { name: appCopy.login.code.submit })).not.toHaveAttribute("aria-busy", "true");
  const field = page.getByRole("textbox", { name: appCopy.login.code.label });
  await field.clear();
  await field.fill(code);
}

test("a booked number logs in with its code and lands on its consultation", async ({ page }) => {
  const mobile = bookedNumber();
  await sendCode(page, mobile);
  await expect(page.getByText(`If +91 ${mobile.slice(0, 2)}xxx x${mobile.slice(-4)} has a visit booked`)).toBeVisible();
  await enter(page, CODE);

  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.consultation.label })).toBeVisible();
  await expect(page.getByText("Morning, 9:00 am–12:00 pm")).toBeVisible();
  await expect(page.getByText("Gurgaon", { exact: true })).toBeVisible();
  await expect(page.getByText(appCopy.home.consultation.free, { exact: true })).toBeVisible();
  // The site's first form booked nothing: ops confirm the time.
  await expect(page.getByText(appCopy.home.consultation.requested)).toBeVisible();
  await expect(page.getByRole("link", { name: appCopy.titles.profile })).toHaveText("RM");
  await expect(page.getByRole("link", { name: appCopy.home.reschedule })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/919034572990\?text=/,
  );
});

test("the session survives a reload, and logging out ends it", async ({ page }) => {
  await sendCode(page, bookedNumber());
  await enter(page, CODE);
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("button", { name: appCopy.profile.logout }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
});

test("a session that ends mid-use goes back to the login, says why, and returns to the page", async ({ page }) => {
  const mobile = bookedNumber();
  await sendCode(page, mobile);
  await enter(page, CODE);
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
  // Home as the service worker keeps it, which the tests otherwise block.
  await page.evaluate(async () => {
    await (await caches.open("mm-app-home")).put("/api/me", new Response("{}"));
  });

  // The session ends while the app is open: it ran out, or was ended on another phone.
  await page.context().clearCookies();
  await page.getByRole("navigation").getByRole("link", { name: appCopy.titles.photos }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
  await expect(page.getByText(appCopy.login.mobile.ended)).toBeVisible();
  expect(await page.evaluate(() => caches.has("mm-app-home"))).toBe(false);
  await expect(page).toHaveURL(/\/photos$/);

  await page.getByRole("textbox", { name: appCopy.login.mobile.label }).fill(mobile);
  await page.getByRole("button", { name: appCopy.login.mobile.send }).click();
  await enter(page, CODE);
  await expect(page.getByText(appCopy.empty.photos.lines[0])).toBeVisible();
});

test("one press logs out, whatever the API says: offline the button waits, and a refusal is owed", async ({ page }) => {
  await sendCode(page, bookedNumber());
  await enter(page, CODE);
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await expect(page.getByRole("link", { name: appCopy.profileMenu.account })).toBeVisible();
  const logOut = page.getByRole("button", { name: appCopy.profile.logout });

  await page.context().setOffline(true);
  await expect(logOut).toBeDisabled();
  await page.context().setOffline(false);
  await expect(logOut).toBeEnabled();

  await page.route("**/api/auth/logout", (route) =>
    route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "e2e" } } }),
  );
  const refused = page.waitForResponse("**/api/auth/logout");
  await logOut.click();
  const login = page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title });
  await expect(login).toBeVisible();
  // The login waits for no answer: the press's own may come after it.
  expect((await refused).status()).toBe(503);

  // Opened again, it is sent again, and heard.
  await page.unroute("**/api/auth/logout");
  const heard = page.waitForResponse("**/api/auth/logout");
  await page.reload();
  await expect(login).toBeVisible();
  expect((await heard).status()).toBe(204);
});

// Before the consultation, the site's try-on, whose look comes back to Photos; once consulted, not on Home.
test("offers a lead the try-on from Home until the consultation", async ({ page }) => {
  await sendCode(page, bookedNumber());
  await enter(page, CODE);
  const tryOn = page.getByRole("link", { name: new RegExp(`^${appCopy.home.rows.tryOn}`) });
  await expect(tryOn).toHaveAttribute("href", appCopy.TRY_ON_URL.local);
  await page.route("**/api/me", async (route) => {
    const answer = await route.fetch({
      url: `http://127.0.0.1:${String(PORTS.app)}/api/me`,
      headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
    });
    const me = (await answer.json()) as Record<string, unknown>;
    const consulted = { date: "2026-10-01", technician: null, recommended: null };
    await route.fulfill({ response: answer, json: { ...me, consulted } });
  });
  await page.reload();
  await expect(page.getByRole("link", { name: appCopy.hairSystems.compare })).toBeVisible();
  await expect(tryOn).toHaveCount(0);
});

test("the tabs reach Visits, the empty Photos and Rewards, and Payments sits under the profile", async ({ page }) => {
  await sendCode(page, bookedNumber());
  await enter(page, CODE);
  const tabs = page.getByRole("navigation");

  await tabs.getByRole("link", { name: appCopy.titles.visits }).click();
  await expect(page.getByText(/day · 9:00\sam–12:00\spm$/)).toBeVisible();
  await expect(tabs.getByRole("link", { name: appCopy.titles.visits })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: appCopy.empty.photos.title }).click();
  await expect(page.getByText(appCopy.empty.photos.lines[0])).toBeVisible();
  // Nothing to show yet, so the site's try-on, whose look comes back here.
  await expect(page.getByRole("link", { name: appCopy.empty.photos.tryOn })).toHaveAttribute(
    "href",
    "http://127.0.0.1:4321/try",
  );
  await tabs.getByRole("link", { name: appCopy.titles.rewards }).click();
  // Rewards is the invite itself; who has been fitted is a page of its own.
  await expect(page.getByText("When a friend is fitted, you both get 3 free service visits.")).toBeVisible();
  // A lead's profile lists no payments yet; the page is there all the same.
  await page.goto("/profile/payments");
  await expect(page.getByText("Nothing to pay yet.")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("When a friend is fitted, you both get 3 free service visits.")).toBeVisible();
});

test("a wrong code says so, in the design’s words, and the fifth voids it", async ({ page }) => {
  await sendCode(page, bookedNumber());
  const field = page.getByRole("textbox", { name: appCopy.login.code.label });
  for (const left of ["4 tries left.", "3 tries left.", "2 tries left.", "1 try left."]) {
    await enter(page, WRONG);
    await expect(page.getByRole("alert")).toHaveText(`That code didn’t match. ${left}`);
    await expect(field).toHaveAttribute("aria-invalid", "true");
  }
  // The next code typed takes the line away; a closed code keeps it, since typing cannot help.
  await field.fill("1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await enter(page, WRONG);
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match, and it no longer works.");
  await expect(page.getByRole("button", { name: appCopy.login.code.submit })).toBeDisabled();
  await field.fill("2");
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match, and it no longer works.");

  await page.getByRole("button", { name: appCopy.login.code.fresh }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await enter(page, CODE);
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
});

// Each code sent is one of five tries, so what is sent is what was typed, and nothing left over from a code refused.
test("a code typed over a refused one is sent as typed, and a refused one put right waits for Continue", async ({
  page,
}) => {
  await sendCode(page, bookedNumber());
  const sent: string[] = [];
  await page.route("**/api/auth/verify", async (route) => {
    sent.push((route.request().postDataJSON() as { code: string }).code);
    await route.fulfill({ json: { verified: false, attempts_left: 5 - sent.length } });
  });
  const field = page.getByRole("textbox", { name: appCopy.login.code.label });
  await enter(page, WRONG);
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match. 4 tries left.");

  // Pressed on its first box, as a person starts again.
  await field.click({ position: { x: 5, y: 20 } });
  await page.keyboard.type("654321");
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match. 3 tries left.");
  expect(sent).toEqual([WRONG, "654321"]);

  // The last digit alone put right: the rest were refused, so it is the client who sends it.
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("29");
  await expect(field).toHaveValue("654322");
  expect(sent).toHaveLength(2);
  await page.getByRole("button", { name: appCopy.login.code.submit }).click();
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match. 2 tries left.");
  expect(sent).toEqual([WRONG, "654321", "654322"]);
});

test("asks for one fresh code when the client taps for one twice", async ({ page }) => {
  await sendCode(page, bookedNumber());
  for (let attempt = 0; attempt < 5; attempt += 1) await enter(page, WRONG);
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match, and it no longer works.");

  // A second code bills a second send, voids the first, and takes another from the day's
  // ceiling for this number: two taps can leave a client unable to log in at all.
  const held = await holdOpen(page, "**/api/auth/otp");
  const fresh = page.getByRole("button", { name: appCopy.login.code.fresh });
  await fresh.click();
  await expect(fresh).toHaveAttribute("aria-busy", "true");
  // Forced, because the tap this guards against is one the client makes whether it is taken or not.
  await fresh.click({ force: true });

  // The fresh code has landed, so any second request has been sent by now: they were let go together.
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(held.asked()).toBe(1);
  await enter(page, CODE);
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
});

test("asks for a code with the token Turnstile gives", async ({ page }) => {
  const asked = page.waitForRequest((request) => request.url().endsWith("/api/auth/otp"));
  await sendCode(page, randomMobile());
  expect((await asked).postDataJSON()).toMatchObject({ turnstile_token: DUMMY_TOKEN });
});

test("says to use the last code when no other can be sent just now", async ({ page }) => {
  await page.clock.install();
  await sendCode(page, randomMobile());
  await page.clock.runFor(31_000);
  await page.route("**/api/auth/otp/resend", (route) =>
    route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "e2e" } } }),
  );
  await page.getByRole("button", { name: appCopy.login.code.resend }).click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.login.code.limited);
  await expect(page.getByRole("link", { name: appCopy.login.messageUs })).toHaveAttribute(
    "href",
    "https://wa.me/919034572990",
  );
});

test("a number out of codes for the day is told so, with WhatsApp under the line", async ({ page }) => {
  await page.route("**/api/auth/otp", (route) =>
    route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "e2e" } } }),
  );
  await page.goto("/");
  await page.getByRole("textbox", { name: appCopy.login.mobile.label }).fill(randomMobile());
  await page.getByRole("button", { name: appCopy.login.mobile.send }).click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.login.mobile.errors.rate_limited);
  await expect(page.getByRole("link", { name: appCopy.login.messageUs })).toHaveAttribute(
    "href",
    "https://wa.me/919034572990",
  );
});

test("a number with no booking sees the same screen, and no code opens it", async ({ page }) => {
  await sendCode(page, randomMobile());
  await expect(page.getByText(appCopy.login.code.sentWhatsapp("|").split("|")[1] ?? "")).toBeVisible();
  await enter(page, CODE);
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match. 4 tries left.");
});

// The site's booking confirmation opens the app with the number typed there.
test("a link from the site’s booking fills in its number, and the code is still asked for", async ({ page }) => {
  const mobile = randomMobile();
  await page.goto(`/#mobile=${mobile}`);
  // Spaced as the design writes a number: "98000 44417".
  await expect(page.getByRole("textbox", { name: appCopy.login.mobile.label })).toHaveValue(formatMobileField(mobile));
  // The number is taken off the address at once, so it is not left in the browser's history.
  await expect(page).not.toHaveURL(/mobile=/);
  await page.getByRole("button", { name: appCopy.login.mobile.send }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.title })).toBeVisible();
});

test("A3 is reached by choice, and points to booking and WhatsApp", async ({ page }) => {
  await sendCode(page, randomMobile());
  await page.getByRole("button", { name: appCopy.login.code.noBooking }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.noBooking })).toBeVisible();
  await expect(page.getByRole("link", { name: appCopy.login.help.book })).toHaveAttribute(
    "href",
    "http://127.0.0.1:4321/book",
  );
  await expect(page.getByRole("link", { name: appCopy.login.help.message })).toHaveAttribute(
    "href",
    "https://wa.me/919034572990",
  );
  await page.getByRole("button", { name: appCopy.login.code.back }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.title })).toBeVisible();
});

test("a phone’s Back steps back through the login, as its back arrows do, and never out of the app", async ({
  page,
}) => {
  await sendCode(page, randomMobile());
  await page.getByRole("button", { name: appCopy.login.code.noBooking }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.noBooking })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.title })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.title })).toBeVisible();

  // Signed in, the login's steps are behind the client: Back from Home leaves the app, as it did before them.
  const mobile = bookedNumber();
  await page.getByRole("button", { name: appCopy.login.code.back }).click();
  await page.getByRole("textbox", { name: appCopy.login.mobile.label }).fill(mobile);
  await page.getByRole("button", { name: appCopy.login.mobile.send }).click();
  await enter(page, CODE);
  await expect(page.getByRole("link", { name: appCopy.titles.profile })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.history.state as unknown)).toBeNull();
});

test("the WhatsApp resend counts down from 30 seconds, and SMS is offered after 30", async ({ page }) => {
  await page.clock.install();
  await sendCode(page, randomMobile());
  await expect(page.getByText(/^Resend on WhatsApp in 30s$/)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.login.code.sms })).toHaveCount(0);
  await page.clock.runFor(12_000);
  await expect(page.getByText(/^Resend on WhatsApp in 18s$/)).toBeVisible();
  await page.clock.runFor(18_000);
  await expect(page.getByRole("button", { name: appCopy.login.code.resend })).toBeVisible();
  // The local API has the stub SMS provider, so SMS is available here.
  await expect(page.getByRole("button", { name: appCopy.login.code.sms })).toBeVisible();
  // The count is shown and not spoken; that it has run out is said once.
  await expect(page.getByRole("status")).toHaveText(appCopy.login.code.canResend);
});

test("the resend’s count runs from when the code was sent, across the help screen and back", async ({ page }) => {
  await page.clock.install();
  await sendCode(page, randomMobile());
  await page.clock.runFor(3_000);
  await page.getByRole("button", { name: appCopy.login.code.noBooking }).click();
  await page.getByRole("button", { name: appCopy.login.code.back }).click();
  await expect(page.getByText(/^Resend on WhatsApp in 27s$/)).toBeVisible();
});

test("says the code comes by SMS once the client asks for it there", async ({ page }) => {
  await page.clock.install();
  await sendCode(page, bookedNumber());
  await page.clock.runFor(31_000);
  // The API counts its 30 seconds on its own clock, which the page's has run ahead of, so it answers here.
  await page.route("**/api/auth/otp/sms", (route) =>
    route.fulfill({
      status: 202,
      json: {
        challenge_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        channel: "sms",
        expires_in_s: 600,
        resend_in_s: 30,
        sms_in_s: null,
      },
    }),
  );
  await page.getByRole("button", { name: appCopy.login.code.sms }).click();
  await expect(page.getByText(appCopy.login.code.sentSms("|").split("|")[1] ?? "")).toBeVisible();
});

test("names each login screen in the browser’s title, and puts focus where the client carries on", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Sign in · Mane Man");
  await sendCode(page, bookedNumber());
  await expect(page).toHaveTitle("Enter the code · Mane Man");
  const field = page.getByRole("textbox", { name: appCopy.login.code.label });
  await expect(field).toBeFocused();

  await enter(page, WRONG);
  await expect(page.getByRole("alert")).toHaveText("That code didn’t match. 4 tries left.");
  await expect(field).toBeFocused();

  await page.getByRole("button", { name: appCopy.login.code.noBooking }).click();
  await expect(page).toHaveTitle(`${appCopy.login.code.noBooking} · Mane Man`);
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.code.noBooking })).toBeFocused();
  await page.getByRole("button", { name: appCopy.login.code.back }).click();
  await expect(field).toBeFocused();
  await page.getByRole("button", { name: appCopy.login.code.back }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeFocused();
});

test("offers no SMS where the API has no SMS provider", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/auth/otp", (route) =>
    route.fulfill({
      status: 202,
      json: {
        challenge_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        channel: "whatsapp",
        expires_in_s: 600,
        resend_in_s: 30,
        sms_in_s: null,
      },
    }),
  );
  await sendCode(page, randomMobile());
  await page.clock.runFor(31_000);
  await expect(page.getByRole("button", { name: appCopy.login.code.resend })).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.login.code.sms })).toHaveCount(0);
});

test("an invalid number is caught before it is sent", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: appCopy.login.mobile.label }).fill("12345");
  await page.getByRole("button", { name: appCopy.login.mobile.send }).click();
  await expect(page.getByRole("alert")).toHaveText(appCopy.login.mobile.errors.invalid);
});

test("each login screen, and Home, meets WCAG 2.2 AA", async ({ page }) => {
  const scan = async () => {
    expect(await axeViolations(page)).toEqual([]);
  };
  await sendCode(page, bookedNumber());
  await scan();
  await enter(page, WRONG);
  await scan();
  await page.getByRole("button", { name: appCopy.login.code.noBooking }).click();
  await scan();
  await page.getByRole("button", { name: appCopy.login.code.back }).click();
  await enter(page, CODE);
  await expect(page.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();
  await scan();
});
