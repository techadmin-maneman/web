// The site's tags (site/src/lib/analytics.ts): each starts with every consent denied, none is given an address's
// fragment, and none starts on /stop, whose address carries the token that stops a person's messages.

import type { Locator, Page } from "@playwright/test";
import { consentBar, stickyBar } from "../site/src/content/site.ts";
import { axeViolations } from "./a11y.ts";
import { byChance } from "./chance.ts";
import { expect, test, analyticsCommands } from "./support.ts";

const DENIED = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
};

const GRANTED = {
  ad_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
  analytics_storage: "granted",
};

/** The page scrolled to its end at once, not over the smooth scroll's time. */
const toTheEnd = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
  });

/**
 * How far a line stands above the cookie bar, once the bar has stopped moving with a phone's foot bar: below zero, the
 * bar covers it.
 */
async function clearance(line: Locator, bar: Locator): Promise<number> {
  await expect(line).toBeVisible();
  // Two frames for the foot bar's watcher to mark the page, then the bar's slide to its end.
  await bar.evaluate(async (shown) => {
    await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
    await Promise.all(shown.getAnimations().map((moving) => moving.finished));
  });
  const [above, under] = [await line.boundingBox(), await bar.boundingBox()];
  if (above === null || under === null) throw new Error("the line or the bar is not drawn");
  return under.y - (above.y + above.height);
}

test.describe("the cookie bar", () => {
  test.use({ consentBarAsks: true });

  test("asks until answered, and a decline keeps every tag denied", async ({ page }) => {
    await page.goto("/");
    const bar = page.getByRole("region", { name: consentBar.label });
    await expect(bar).toContainText(consentBar.text);
    // No answer is kept yet, so none is said.
    await expect(bar.getByText(consentBar.chosen.granted)).toBeHidden();
    await expect(bar.getByText(consentBar.chosen.denied)).toBeHidden();
    expect(await axeViolations(page, (axe) => axe.include("[data-consent-bar]"))).toEqual([]);
    // The API hears of it, so nothing the browser's touches kept for Meta is sent (ADR 0288).
    const declined = page.waitForRequest(
      (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/landings/declined",
    );
    await bar.getByRole("button", { name: consentBar.decline }).click();
    await declined;
    await expect(bar).toBeHidden();
    expect(await analyticsCommands(page)).toContainEqual(["consent", "update", DENIED]);

    await page.goto("/guides");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(bar).toBeHidden();
    expect(await analyticsCommands(page)).toContainEqual(["consent", "default", DENIED]);
  });

  test("an accept grants Google's tags, here and on the next page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: consentBar.accept }).click();
    expect(await analyticsCommands(page)).toContainEqual(["consent", "update", GRANTED]);

    await page.goto("/guides");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await analyticsCommands(page)).toContainEqual(["consent", "default", GRANTED]);
  });

  test("comes back from Cookie choices in the footer, so an accept can become a decline", async ({ page }) => {
    await page.goto("/guides");
    const bar = page.getByRole("region", { name: consentBar.label });
    await bar.getByRole("button", { name: consentBar.accept }).click();
    await expect(bar).toBeHidden();

    const choices = page.getByRole("contentinfo").getByRole("button", { name: consentBar.change });
    await choices.click();
    await expect(bar).toBeVisible();
    // The bar opens over the footer: the focus goes to the bar, neither answer, and back to the button once answered.
    await expect(bar).toBeFocused();
    await expect(bar.getByText(consentBar.chosen.granted)).toBeVisible();
    await expect(bar.getByText(consentBar.chosen.denied)).toBeHidden();
    await bar.getByRole("button", { name: consentBar.decline }).click();
    await expect(bar).toBeHidden();
    await expect(choices).toBeFocused();
    expect(await analyticsCommands(page)).toContainEqual(["consent", "update", DENIED]);
    await page.reload();
    expect(await analyticsCommands(page)).toContainEqual(["consent", "default", DENIED]);
  });

  // The home page's footer kept no room for the bar, which covered its last line.
  test("keeps the bar's room beneath the home page's footer", async ({ page }) => {
    await page.goto("/");
    const bar = page.getByRole("region", { name: consentBar.label });
    await expect(bar).toBeVisible();
    await toTheEnd(page);
    const last = page.getByRole("contentinfo").locator(".registered > *").last();
    expect(await clearance(last, bar)).toBeGreaterThanOrEqual(0);
  });

  // The bar's room on a phone's flow lost the foot bar's height it had counted: /try's buttons still clear it. It asks
  // from the try-on's second step (ADR 0371).
  test("leaves the try-on's buttons above it", async ({ page }) => {
    await page.goto("/try?state=looks");
    const bar = page.getByRole("region", { name: consentBar.label });
    await expect(bar).toBeVisible();
    await toTheEnd(page);
    const last = page.getByRole("main").getByRole("button").last();
    await expect(last).toBeVisible();
    expect(await clearance(last, bar)).toBeGreaterThanOrEqual(0);
  });

  // A browser that refused storage said no answer when the bar came back, though one was given on the page.
  test("says the answer given on the page, where storage refuses to keep it", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("Refused", "SecurityError");
      };
    });
    await page.goto("/guides");
    const bar = page.getByRole("region", { name: consentBar.label });
    await bar.getByRole("button", { name: consentBar.accept }).click();
    await page.getByRole("contentinfo").getByRole("button", { name: consentBar.change }).click();
    await expect(bar.getByText(consentBar.chosen.granted)).toBeVisible();
  });

  // It stood a foot bar's height above the window's foot while the home page's bar was still down beneath the hero.
  test("stands at the window's foot until a phone's home bar is up, then above it", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "390", "only a phone's home page has the foot bar");
    await page.goto("/");
    const bar = page.getByRole("region", { name: consentBar.label });
    const foot = page.getByRole("navigation", { name: stickyBar.label });
    const bottom = async () => {
      const box = await bar.boundingBox();
      return (box?.y ?? 0) + (box?.height ?? 0);
    };
    await expect(foot).toBeHidden();
    expect(page.viewportSize()?.height ?? 0).toBeCloseTo((await bottom()) + 16, 0);

    await page.locator('[data-section="range"]').evaluate((section) => {
      section.scrollIntoView();
    });
    await expect(foot).toBeVisible();
    // Within a pixel of the 16 px gap, once the foot bar has slid up.
    const gap = async () => ((await foot.boundingBox())?.y ?? 0) - (await bottom());
    await expect.poll(async () => Math.abs((await gap()) - 16)).toBeLessThanOrEqual(1);
  });

  test("keeps a decline while Cookie choices asks again, until another answer is picked", async ({ page }) => {
    await page.goto("/guides");
    const bar = page.getByRole("region", { name: consentBar.label });
    await bar.getByRole("button", { name: consentBar.decline }).click();
    await page.reload();

    // Tapped at the page's foot, where the bar opens over it: its line moves up, clear of the bar, into the room the
    // footer keeps for it.
    await toTheEnd(page);
    const choices = page.getByRole("contentinfo").getByRole("button", { name: consentBar.change });
    await choices.click();
    await expect(bar).toBeVisible();
    await expect(bar.getByText(consentBar.chosen.denied)).toBeVisible();
    await expect(bar.getByText(consentBar.chosen.granted)).toBeHidden();
    expect(await analyticsCommands(page)).not.toContainEqual(["consent", "update", GRANTED]);
    expect(await clearance(choices, bar)).toBeGreaterThanOrEqual(0);
    await page.reload();
    await expect(bar).toBeHidden();
    expect(await analyticsCommands(page)).toContainEqual(["consent", "default", DENIED]);
  });

  // The bar's Privacy link opens a tab of its own, which asks too, over a page still asking.
  for (const { answer, button, told } of [
    { answer: "a decline", button: consentBar.decline, told: DENIED },
    { answer: "an accept", button: consentBar.accept, told: GRANTED },
  ]) {
    test(`takes ${answer} given in another tab, tells the tags here, and goes`, async ({ page, context }) => {
      await page.goto("/guides");
      const bar = page.getByRole("region", { name: consentBar.label });
      await expect(bar).toBeVisible();
      const opened = context.waitForEvent("page");
      await bar.getByRole("link", { name: consentBar.privacy }).click();
      const other = await opened;
      await other.getByRole("button", { name: button, exact: true }).click();

      await expect(bar).toBeHidden();
      await expect(page).toHaveURL(/\/guides$/);
      expect(await analyticsCommands(page)).toContainEqual(["consent", "update", told]);
    });
  }

  for (const seed of [1, 2, 3, 4]) {
    test(`holds one answer in two tabs, answered and asked again by chance: seed ${String(seed)}`, async ({
      page,
      context,
    }) => {
      const pick = byChance(seed);
      const tabs = [page, await context.newPage()].map((tab) => ({
        tab,
        bar: tab.getByRole("region", { name: consentBar.label }),
        asks: true,
      }));
      let kept: "granted" | "denied" | null = null;
      for (const { tab } of tabs) await tab.goto("/guides");
      for (let step = 0; step < 12; step += 1) {
        const here = pick([0, 1]);
        const event = pick(["accept", "decline", "choices", "reload"] as const);
        for (const [at, each] of tabs.entries()) {
          if (at !== here) continue;
          if (event === "reload") {
            await each.tab.reload();
            each.asks = kept === null;
          } else if (event === "choices") {
            // The button is the footer's; the bar may stand over it, as it does while it asks.
            await each.tab.getByRole("contentinfo").getByRole("button", { name: consentBar.change }).press("Enter");
            each.asks = true;
          } else if (each.asks) {
            await each.bar.getByRole("button", { name: consentBar[event], exact: true }).click();
            const answer = event === "accept" ? "granted" : "denied";
            // The same answer again is no news to the other tab, whose bar goes on asking if it was brought back.
            for (const other of tabs) if (other === each || kept !== answer) other.asks = false;
            kept = answer;
          }
        }
        for (const { tab, bar, asks } of tabs) {
          await expect(bar, `step ${String(step)}, ${event}`).toBeVisible({ visible: asks });
          const told = (await analyticsCommands(tab)).findLast(([command]) => command === "consent")?.[2];
          expect(told, `step ${String(step)}, ${event}`).toMatchObject(kept === "denied" ? DENIED : GRANTED);
        }
      }
    });
  }

  test("takes an accept given in another tab on /stop, and starts no tag there", async ({ page, context }) => {
    await page.goto("/stop#a-stop-token");
    const bar = page.getByRole("region", { name: consentBar.label });
    await expect(bar).toBeVisible();
    const other = await context.newPage();
    await other.goto("/guides");
    await other.getByRole("button", { name: consentBar.accept, exact: true }).click();

    await expect(bar).toBeHidden();
    expect(await analyticsCommands(page)).toEqual([]);
  });
});

test("starts every tag with consent denied, and gives none an address’s fragment", async ({ page }) => {
  await page.goto("/#faq");
  const commands = await analyticsCommands(page);
  expect(commands).toContainEqual(["consent", "default", DENIED]);
  expect(commands).toContainEqual(["set", { page_location: `${new URL(page.url()).origin}/` }]);
});

test("starts no tag on /stop", async ({ page }) => {
  await page.goto("/stop#a-stop-token");
  expect(await analyticsCommands(page)).toEqual([]);
});

// Where a payment link's WhatsApp button lands (docs/decisions/0300-payment-links-on-whatsapp.md).
for (const path of ["/pay", "/pay-again"]) {
  test(`starts no tag on ${path}`, async ({ page }) => {
    await page.goto(path);
    expect(await analyticsCommands(page)).toEqual([]);
  });
}
