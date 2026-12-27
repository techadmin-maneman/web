// Razorpay in the app's browser tests, against the local mm-api, whose payments are a stub. Checkout's script is
// replaced by one that pays or fails at once, and Razorpay's confirmation, which reaches only a real webhook, is
// shown by answering the hold's poll as booked.

import type { Page } from "@playwright/test";

/**
 * No real Razorpay in a booking test: the pay step loads Checkout as it opens, and a test should not wait on
 * Razorpay's servers. Only checkout-policy.e2e.ts lets the real script in. Registered before a test's own fake, which
 * therefore answers first.
 */
export async function noRealCheckout(page: Page): Promise<void> {
  await page.route(/^https:\/\/(checkout|cdn)\.razorpay\.com\//, (route) => route.abort());
}

/** Checkout that pays, or fails, as soon as it opens. */
export async function fakeCheckout(page: Page, outcome: "paid" | "failed"): Promise<void> {
  await page.route("https://checkout.razorpay.com/v1/checkout.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.Razorpay = function (options) {
        const failed = [];
        this.on = (event, handler) => { if (event === "payment.failed") failed.push(handler); };
        this.open = () => setTimeout(() => ${
          outcome === "paid"
            ? 'options.handler({ razorpay_payment_id: "pay_fake" })'
            : "failed.forEach((handler) => handler({}))"
        }, 50);
      };`,
    }),
  );
}

interface LeftOpen {
  /** The timeout Checkout was opened with, in seconds, and when, on the page's clock. */
  readonly timeout: number;
  readonly openedAt: number;
  pay(): void;
  close(): void;
}

/**
 * Checkout that stays open, over the whole window as Razorpay's own is, until the test pays in it (paidInCheckout) or
 * closes it (closedCheckout).
 */
export async function checkoutLeftOpen(page: Page): Promise<void> {
  await page.route("https://checkout.razorpay.com/v1/checkout.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.Razorpay = function (options) {
        this.on = () => {};
        this.open = () => {
          const own = document.createElement("div");
          own.dataset.checkout = "";
          own.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#000";
          document.body.append(own);
          const then = (does) => () => { own.remove(); does(); };
          window.__checkout = {
            timeout: options.timeout,
            openedAt: Date.now(),
            pay: then(() => options.handler({ razorpay_payment_id: "pay_fake" })),
            close: then(() => options.modal.ondismiss()),
          };
        };
      };`,
    }),
  );
}

/** What of the page is seen or pressed through an open Checkout, looked for every 20 px over the whole window. */
export function seenOverCheckout(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seen = new Set<string>();
    for (let y = 1; y < innerHeight; y += 20) {
      for (let x = 1; x < innerWidth; x += 20) {
        const top = document.elementFromPoint(x, y);
        const own = top?.closest("[data-checkout]") ?? null;
        if (own === null) seen.add(top?.outerHTML.slice(0, 120) ?? "nothing");
      }
    }
    return [...seen];
  });
}

/** Waits for Checkout to open; its timeout, and when it opened. */
export async function checkoutOpened(page: Page): Promise<{ timeout: number; openedAt: number }> {
  await page.waitForFunction(() => (window as unknown as { __checkout?: LeftOpen }).__checkout !== undefined);
  return page.evaluate(() => {
    const checkout = (window as unknown as { __checkout: LeftOpen }).__checkout;
    return { timeout: checkout.timeout, openedAt: checkout.openedAt };
  });
}

export async function paidInCheckout(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __checkout: LeftOpen }).__checkout.pay();
  });
}

export async function closedCheckout(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __checkout: LeftOpen }).__checkout.close();
  });
}

/**
 * Checkout that paints a window of its own across the page, as Razorpay's iframe does, and records whether the page
 * let it through: `window.__checkoutOnTop`. A sheet left open with showModal() sits in the browser's top layer, above
 * every z-index and with the rest of the page inert, so Checkout would be drawn under it and take no taps.
 */
export async function checkoutOnTop(page: Page): Promise<void> {
  await page.route("https://checkout.razorpay.com/v1/checkout.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.__checkoutOnTop = null;
      window.Razorpay = function (options) {
        this.on = () => {};
        this.open = () => {
          const own = document.createElement("div");
          own.id = "fake-checkout";
          own.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#000";
          document.body.append(own);
          setTimeout(() => {
            const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
            window.__checkoutOnTop = top === own;
            own.remove();
            options.handler({ razorpay_payment_id: "pay_fake" });
          }, 50);
        };
      };`,
    }),
  );
}

/**
 * The hold's poll answered as Razorpay's webhook and FSM would leave it: paid and booked. The hold is the one the
 * page was given; only the browser resolves app.localhost, so the test cannot fetch it again itself.
 */
export async function confirmedByRazorpay(page: Page): Promise<void> {
  await paidAndThen(page, { state: "booked", visit_id: crypto.randomUUID() });
}

/** The hold's poll answered as paid and not yet booked, however long it is asked: the booking slow to come. */
export async function paidNotYetBooked(page: Page): Promise<void> {
  await paidAndThen(page, {});
}

/** The hold's poll answered as a paid hold that could not be booked: let go, and its payment refunded. */
export async function refundedAfterPaying(page: Page): Promise<void> {
  await paidAndThen(page, { state: "released" });
}

async function paidAndThen(page: Page, outcome: Record<string, unknown>): Promise<void> {
  let hold: Record<string, unknown> = {};
  page.on("response", (response) => {
    if (response.request().method() === "POST" && response.url().endsWith("/api/holds")) {
      void response.json().then((body: Record<string, unknown>) => {
        hold = body;
      });
    }
  });
  await page.route(/\/api\/holds\/[0-9a-f-]{36}$/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { ...hold, paid: true, ...outcome } })
      : route.fallback(),
  );
}
