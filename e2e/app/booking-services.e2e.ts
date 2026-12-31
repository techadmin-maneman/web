// Booking in the app for the fitted client with an address of
// e2e/app/booker.ts, against the local mm-api, with Razorpay faked
// (e2e/app/checkout-fakes.ts): the address asked for first when there is none
// (ADR 0079), what booking also agrees to on the pay step (ADR 0080), and the
// service booked: picked first where its kind offers more than one, the one
// the app offers chosen (ADR 0085, ADR 0086).

import type { Page } from "@playwright/test";
import { addDays, indiaDate } from "../../src/lib/india-time.ts";
import { expect, test } from "../support.ts";
import { noRealCheckout } from "./checkout-fakes.ts";
import { continueToPayment } from "./picking.ts";
import { nextVisitClients } from "./next-visit.ts";
import { logIn } from "./signed-in.ts";
import {
  FREE_UNTIL,
  toPayment,
  openSheet,
  holdAs,
  scanOf,
  passedThrough,
  LATE_FEE,
  FIRST_FIT,
  LATE_FEE_LINE,
} from "./booking-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { PRICE } from "../prices.ts";
import { priceFigures } from "../../apps/app/src/lib/money.ts";

// One client, one hold at a time: a new hold lets the client's earlier one go, so these run one after another, in
// order. One failing leaves the rest to run.
test.describe.configure({ mode: "default" });

test.beforeEach(async ({ page }) => {
  await noRealCheckout(page);
});

/** A service ops added beside the service visit, which the local database does not hold, with GST as it will be. */
const PREMIUM = {
  type: "service",
  tier: "premium",
  name: "Premium service visit",
  description: "A deeper clean and a fresh bond.",
  minutes: 120,
  price: { amount_ex_gst: 300000, amount: 354000, gst_percent: 18 },
  parts: null,
  add_ons: [],
};

/** The premium service's price as the app writes it: what is charged, and its GST split beneath on the pay step. */
const PREMIUM_FIGURES = priceFigures(PREMIUM.price);

interface Offered {
  readonly type: string;
  readonly tier: string;
}

interface Booking {
  readonly services: Offered[];
  readonly next: unknown;
}

/** India's date `days` from today. */
const indiaDay = (days: number) => addDays(indiaDate(new Date()), days);

/**
 * The booker's Home with a premium service visit beside the standard one, and a service visit offered next as the
 * service `offered`, tomorrow. Signed out, Home is a refusal, and passes as it is.
 */
async function premiumBeside(page: Page, offered: string): Promise<void> {
  await passedThrough(page, "**/api/me", (me: { booking?: Booking }) =>
    me.booking === undefined
      ? me
      : {
          ...me,
          booking: {
            ...me.booking,
            services: me.booking.services.flatMap((each) =>
              each.type === "service" && each.tier === "standard" ? [each, PREMIUM] : [each],
            ),
            next: { type: "service", tier: offered, due_on: indiaDay(1), date: indiaDay(1), window: null },
          },
        },
  );
  // The local database holds no premium service, so its days are the service visit's, under its own name.
  await passedThrough(
    page,
    /\/api\/availability\?/,
    (days: Record<string, unknown>, url) =>
      url.searchParams.get("tier") === "premium"
        ? {
            ...days,
            service: { tier: PREMIUM.tier, name: PREMIUM.name, minutes: PREMIUM.minutes },
            price: PREMIUM.price,
          }
        : days,
    (url) => {
      url.searchParams.delete("tier");
      return url;
    },
  );
}

/** Every body the page sends to hold a window. */
function holdsSent(page: Page): unknown[] {
  const sent: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/holds")) sent.push(request.postDataJSON());
  });
  return sent;
}

/** Picks a visit on the sheet's first step, where its kind offers more than one, and goes on. */
async function pickVisit(page: Page, name: RegExp): Promise<void> {
  const visits = page.getByRole("dialog", { name: appCopy.booking.service.title });
  await visits.getByRole("radio", { name }).check();
  await visits.getByRole("button", { name: appCopy.booking.service.continue }).click();
}

/** From the day and time, the first free day, chosen as the step opens, and a free time, as far as the review. */
async function datesToPayment(page: Page): Promise<void> {
  await expect(page.getByRole("dialog", { name: appCopy.booking.when.title })).toBeVisible();
  await continueToPayment(page);
}

// "Clients should see all the available options. There should
// be no message us for anything."
test("offers every service of the kind it books, the one offered chosen, with how long each takes and what it costs", async ({
  page,
}) => {
  await premiumBeside(page, "standard");
  await openSheet(page);
  const visits = page.getByRole("dialog", { name: appCopy.booking.service.title });
  await expect(visits.getByText(appCopy.booking.step(1, 3))).toBeAttached();
  const kind = visits.getByRole("radiogroup", { name: appCopy.VISIT_TYPES.service });
  await expect(kind.getByRole("radio")).toHaveCount(2);
  // The service the app offers the next visit as, which the client may keep or change.
  const standard = kind.getByRole("radio", { name: /^Service visit/ });
  await expect(standard).toBeChecked();
  await expect(kind).toContainText("90 minutes");
  await expect(kind).toContainText(PRICE.service);
  await expect(kind).toContainText("2 hours");
  // The line ops wrote for a service sits under its name; one with none shows its name alone.
  await expect(kind).toContainText("A deeper clean and a fresh bond.");
  // What is charged, with no GST split beside it: the step says once, under the choices, that prices include GST.
  await expect(kind).toContainText(PREMIUM_FIGURES.amount);
  await expect(kind).not.toContainText(PREMIUM_FIGURES.split ?? "");
  await expect(visits.getByText(appCopy.pricesIncludeGst, { exact: true })).toHaveCount(1);
  await expect(visits.getByRole("link")).toHaveCount(0);
  await scanOf(page);
  // One choice among them, one tab stop, and the arrow keys move between them.
  await standard.focus();
  await page.keyboard.press("ArrowDown");
  await expect(kind.getByRole("radio", { name: /^Premium service visit/ })).toBeChecked();
  await expect(kind.getByRole("radio", { name: /^Premium service visit/ })).toBeFocused();
});

test("opens on the service offered, books it, and names it on the pay step", async ({ page }) => {
  await premiumBeside(page, "premium");
  const held = holdsSent(page);
  await holdAs(page, { service: { tier: "premium", name: PREMIUM.name, minutes: 120 }, price: PREMIUM.price });
  await openSheet(page);
  const visits = page.getByRole("dialog", { name: appCopy.booking.service.title });
  await expect(visits.getByRole("radio", { name: /^Premium service visit/ })).toBeChecked();
  await visits.getByRole("button", { name: appCopy.booking.service.continue }).click();
  await datesToPayment(page);

  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText("Premium service visit", { exact: true })).toBeVisible();
  await expect(pay.getByRole("row", { name: appCopy.booking.priceTable.total })).toContainText(PREMIUM_FIGURES.amount);
  await expect(pay.getByText(PREMIUM_FIGURES.split ?? "", { exact: true })).toBeVisible();
  expect(held).toMatchObject([{ type: "service", tier: "premium" }]);
});

test("books another service of the kind the client picks instead of the one offered", async ({ page }) => {
  await premiumBeside(page, "premium");
  const held = holdsSent(page);
  await holdAs(page, {});
  await openSheet(page);
  await pickVisit(page, /^Service visit/);
  await datesToPayment(page);
  await expect(
    page
      .getByRole("dialog", { name: appCopy.booking.pay.title })
      .getByText(appCopy.VISIT_TYPES.service, { exact: true }),
  ).toBeVisible();
  expect(held).toMatchObject([{ type: "service", tier: "standard" }]);
});

test("books the one service of its kind without asking, and names it on the pay step", async ({ page }) => {
  const held = holdsSent(page);
  await holdAs(page, {});
  await toPayment(page);
  await expect(page.getByRole("heading", { name: appCopy.booking.service.title })).toHaveCount(0);
  await expect(
    page
      .getByRole("dialog", { name: appCopy.booking.pay.title })
      .getByText(appCopy.VISIT_TYPES.service, { exact: true }),
  ).toBeVisible();
  expect(held).toMatchObject([{ type: "service", tier: "standard" }]);
});

test("names a first fit’s service and how long it takes, and sends no one to WhatsApp for another", async ({
  page,
}) => {
  await holdAs(page, {
    type: "first_fit",
    service: { tier: "standard", name: "First fit", minutes: 180 },
    price: FIRST_FIT,
    late_fee: LATE_FEE,
    late_change_charge: "late_fee",
  });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(appCopy.VISIT_TYPES.first_fit, { exact: true })).toBeVisible();
  await expect(pay.getByText("3 hours", { exact: true })).toBeVisible();
  await expect(pay.getByText("Premium? Message us")).toHaveCount(0);
  await expect(pay.locator('a[href*="wa.me"]')).toHaveCount(0);
});

test("writes a first fit’s late fee as charged, with its GST split beside it", async ({ page }) => {
  await holdAs(page, { type: "first_fit", price: FIRST_FIT, late_fee: LATE_FEE, late_change_charge: "late_fee" });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(LATE_FEE_LINE)).toBeVisible();
});

// What a late change costs is what the booking is sold under, which ops set (docs/decisions/0088-every-policy-in-the-console.md).
test("says a late change keeps the payment, never a late fee, where the booking is sold so", async ({ page }) => {
  await holdAs(page, { type: "first_fit", price: FIRST_FIT, late_fee: null, late_change_charge: "visit" });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(FREE_UNTIL)).toBeVisible();
  await expect(pay.getByText(/Moving or cancelling inside/)).toHaveCount(0);
});

/**
 * A replacement's hair systems, as the API offers every one on sale (ADR 0253): the seed sells the standard
 * replacement and Essential's. The seed's client has no hair system on record, so the one worn is given here.
 */
const WORN = { code: "standard", name: "Mane Man Standard" };
const CHEAPER = { tier: "essential", name: "Mane Man Essential", visit: "Mane Man Essential replacement" };

/** The seeded client due a replacement, signed in wearing WORN, its sheet open on the choice of hair system. */
async function choosingTier(page: Page) {
  const { replacement } = nextVisitClients();
  await passedThrough(page, "**/api/me", (me: Record<string, unknown>) =>
    "hair_system" in me
      ? {
          ...me,
          hair_system: {
            package: WORN.code,
            name: WORN.name,
            fitted_on: indiaDay(-170),
            replace_after_months: 6,
            due_on: indiaDay(10),
            replacement_opens_on: indiaDay(-5),
            last_service_on: null,
            next_service_on: null,
          },
        }
      : me,
  );
  await logIn(page, replacement.mobile);
  await page.getByRole("button", { name: appCopy.home.prompt.bookNext }).click();
  return page.getByRole("dialog", { name: appCopy.booking.tier.head });
}

test("offers a replacement's hair systems, the one worn chosen to keep, and opens the days of the one chosen", async ({
  page,
}) => {
  const tiers = await choosingTier(page);
  // The API's own two replacements, the one worn chosen as the sheet opens.
  await expect(tiers.getByRole("radio")).toHaveCount(2);
  await expect(tiers.getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(tiers.getByRole("radio", { name: new RegExp(WORN.name) })).toBeChecked();
  await expect(tiers.getByText(appCopy.booking.tier.keep, { exact: true })).toBeVisible();
  // Each by its hair system's name, not its replacement visit's.
  await expect(tiers.getByText(WORN.name, { exact: true })).toBeVisible();
  await expect(tiers.getByText(CHEAPER.name, { exact: true })).toBeVisible();
  await tiers.getByRole("radio", { name: new RegExp(CHEAPER.name) }).check();
  await expect(tiers.getByText(appCopy.booking.tier.downgrade, { exact: true })).toBeVisible();
  const { downgrade, from, oldBack } = appCopy.booking.tier;
  await expect(
    tiers.getByRole("status").getByText(from(downgrade, WORN.name, CHEAPER.name), { exact: true }),
  ).toBeVisible();
  await expect(tiers.getByRole("status")).toContainText(oldBack(WORN.name));
  await scanOf(page);

  const days = page.waitForResponse((answer) => {
    const url = new URL(answer.url());
    return url.pathname === "/api/availability" && url.searchParams.get("tier") === CHEAPER.tier;
  });
  await tiers.getByRole("button", { name: appCopy.booking.tier.next }).click();
  expect((await days).ok()).toBe(true);
  await expect(page.getByRole("dialog", { name: appCopy.booking.when.titleDate })).toBeVisible();
});

// A size no stock code is made to is ordered and booked by ops on WhatsApp (ADR 0253); the API says so for it alone.
/** The tier step, the API answering CHEAPER's days as made to order and the ask with `asked`. */
async function madeToOrder(page: Page, asked: { status: number; json: object }) {
  await page.route(/\/api\/availability\?/, (route) =>
    new URL(route.request().url()).searchParams.get("tier") === CHEAPER.tier
      ? route.fulfill({ status: 422, json: { error: { code: "made_to_order", request_id: "e2e" } } })
      : route.fallback(),
  );
  const sent: unknown[] = [];
  await page.route("**/api/me/made-to-order", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill(asked);
  });
  const tiers = await choosingTier(page);
  await tiers.getByRole("radio", { name: new RegExp(CHEAPER.name) }).check();
  await tiers.getByRole("button", { name: appCopy.booking.tier.next }).click();
  return { tiers, sent, made: page.getByRole("dialog", { name: appCopy.booking.madeToOrder.title }) };
}

test("sends ops the ask for a hair system made to order, says we'll order it, and closes on Done", async ({ page }) => {
  const copy = appCopy.booking.madeToOrder;
  const { made, sent } = await madeToOrder(page, { status: 201, json: { requested_at: new Date().toISOString() } });
  await expect(made.getByRole("status")).toContainText(copy.ordering);
  expect(sent).toEqual([{ type: "replacement", tier: CHEAPER.tier }]);
  await expect(made.getByRole("link", { name: copy.questions })).toHaveAttribute(
    "href",
    new RegExp(encodeURIComponent(copy.about(CHEAPER.visit))),
  );
  await scanOf(page);
  await made.getByRole("button", { name: copy.done }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("asks the client to send the ask on WhatsApp where it cannot reach us, and goes back to the choice", async ({
  page,
}) => {
  const copy = appCopy.booking.madeToOrder;
  const { made, tiers } = await madeToOrder(page, {
    status: 422,
    json: { error: { code: "not_made_to_order", request_id: "e2e" } },
  });
  await expect(made.getByRole("status")).toHaveText(copy.title);
  await expect(made.getByRole("link", { name: copy.ask })).toHaveAttribute(
    "href",
    new RegExp(encodeURIComponent(copy.asking(CHEAPER.visit))),
  );
  await scanOf(page);
  await made.getByRole("button", { name: appCopy.booking.back }).click();
  await expect(tiers.getByRole("radio", { name: new RegExp(CHEAPER.name) })).toBeChecked();
});
