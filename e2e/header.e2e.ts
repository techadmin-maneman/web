// The header's two panels (site/src/components/Header.astro): a laptop's four hair systems, under the first link, and the
// menu below a laptop's width (ADR 0386).

import type { Locator, Page } from "@playwright/test";
import { axeViolations } from "./a11y.ts";
import { expect, test } from "./support.ts";
import { wrappedButtons } from "./wrapped-buttons.ts";
import { guidesPage } from "../site/src/content/guides.ts";
import { hairSystems } from "../site/src/content/hair-systems.ts";
import * as siteCopy from "../site/src/content/site.ts";

const { header } = siteCopy;

const systemsButton = (page: Page) => page.locator("header .sections summary");
const menuButton = (page: Page) => page.locator("header").getByLabel(header.menu.label, { exact: true });
const menuPanel = (page: Page) => page.locator("header .menu-panel");

/** Where each link goes, in the order drawn. */
const addresses = (links: Locator) => links.evaluateAll((all) => all.map((link) => link.getAttribute("href")));

test.describe("a laptop's hair systems", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "1440", "below a laptop's width they are in the menu");
    await page.goto("/guides");
  });

  test("open under the bar: the four, and the way to compare them", async ({ page }) => {
    const panel = page.locator("header .systems");
    await expect(panel).toBeHidden();
    await systemsButton(page).click();
    await expect(panel).toBeVisible();
    // Its link is underlined while it is open, wherever the pointer is.
    await page.mouse.move(40, 860);
    const [line, words] = await systemsButton(page).evaluate((summary) => {
      const style = getComputedStyle(summary);
      return [style.textDecorationColor, style.color];
    });
    expect(line).toBe(words);
    expect(await addresses(panel.getByRole("link"))).toEqual([
      ...hairSystems.map(({ slug }) => `/hair-patches/${slug}`),
      "/hair-patches#side-by-side",
    ]);
    const bar = await page.locator("header").boundingBox();
    const drawn = await panel.boundingBox();
    expect(drawn).toMatchObject({ x: bar?.x, y: (bar?.y ?? 0) + (bar?.height ?? 0), width: bar?.width });
    expect(await axeViolations(page)).toEqual([]);
    await systemsButton(page).click();
    await expect(panel).toBeHidden();
  });

  test("fetch no photograph until they are opened", async ({ page }) => {
    const photographs = page.locator("header .systems img");
    const fetched = () =>
      photographs.evaluateAll((all) => all.filter((img) => (img as HTMLImageElement).complete).length);
    await page.waitForLoadState("networkidle");
    expect(await photographs.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).currentSrc))).toEqual([
      "",
      "",
      "",
      "",
    ]);
    await systemsButton(page).click();
    await expect.poll(fetched).toBe(4);
  });

  test("shut on Escape, with the focus back on their button", async ({ page }) => {
    await systemsButton(page).focus();
    await page.keyboard.press("Enter");
    const panel = page.locator("header .systems");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(panel.getByRole("link").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(systemsButton(page)).toBeFocused();
  });

  test("shut on a press outside them, and once the keyboard has gone past them", async ({ page }) => {
    const panel = page.locator("header .systems");
    await systemsButton(page).click();
    await page.mouse.click(40, 860);
    await expect(panel).toBeHidden();
    await systemsButton(page).focus();
    await page.keyboard.press("Enter");
    for (let link = 0; link < 5; link += 1) await page.keyboard.press("Tab");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(panel).toBeHidden();
    await expect(page.locator("header .sections").getByRole("link", { name: header.nav[0]?.label })).toBeFocused();
  });

  test("shut on a link to a part of the page they are on", async ({ page }) => {
    await page.goto("/hair-patches");
    await systemsButton(page).click();
    await page.locator("header .systems").getByRole("link", { name: siteCopy.range.more }).click();
    await expect(page.locator("header .systems")).toBeHidden();
    await expect(page.locator("#side-by-side")).toBeInViewport();
  });

  test("shut as the window narrows to the menu's width, and stay shut as it widens", async ({ page }) => {
    await systemsButton(page).click();
    await page.setViewportSize({ width: 1023, height: 900 });
    await expect(menuButton(page)).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 900 });
    await expect(systemsButton(page)).toBeVisible();
    await expect(page.locator("header .systems")).toBeHidden();
  });
});

test("marks the page a visitor is on", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "1440", "a laptop draws the links");
  for (const [path, marked] of [
    ["/hair-patches", header.systems],
    ["/hair-patches/active", header.systems],
    ["/try", "Try-on"],
  ] as const) {
    await page.goto(path);
    const current = page.locator("header .sections [aria-current]");
    await expect(current, path).toHaveText(marked);
    await expect(current, path).toHaveCSS("text-decoration-line", "underline");
  }
  await page.goto("/guides");
  await expect(page.locator("header .sections [aria-current]")).toHaveCount(0);
});

test.describe("the menu", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "390", "a laptop draws the links");
    await page.goto("/guides");
  });

  test("fills the screen under the bar with every link, Sign in and the ways to reach us", async ({ page }) => {
    await expect(menuPanel(page)).toBeHidden();
    await menuButton(page).click();
    expect(await addresses(menuPanel(page).getByRole("navigation").getByRole("link"))).toEqual([
      "/hair-patches",
      ...header.nav.map(({ href }) => href),
      ...header.menu.more.map(({ href }) => href),
    ]);
    const foot = menuPanel(page).locator(".menu-foot");
    await expect(foot.getByRole("link", { name: header.signIn })).toBeVisible();
    await expect(foot.getByRole("link", { name: siteCopy.stickyBar.whatsappLabel })).toHaveAttribute(
      "href",
      "https://wa.me/919034572990",
    );
    await expect(foot.getByRole("link", { name: siteCopy.stickyBar.callLabel })).toHaveAttribute(
      "href",
      siteCopy.call.href,
    );
    const bar = await page.locator("header").boundingBox();
    const drawn = await menuPanel(page).boundingBox();
    expect((drawn?.y ?? 0) + (drawn?.height ?? 0)).toBe(844);
    expect(drawn).toMatchObject({ x: 0, y: bar?.height, width: 390 });
    expect(await axeViolations(page)).toEqual([]);
    await menuButton(page).click();
    await expect(menuPanel(page)).toBeHidden();
  });

  test("holds the page behind it out of reach until it shuts", async ({ page }) => {
    await menuButton(page).click();
    for (let stop = 0; stop < 20; stop += 1) {
      await page.keyboard.press("Tab");
      const inside = await page
        .locator("header")
        .evaluate((bar) => document.activeElement === document.body || bar.contains(document.activeElement));
      expect(inside, `stop ${String(stop)}`).toBe(true);
    }
    await menuButton(page).click();
    await expect(menuPanel(page)).toBeHidden();
    await expect(page.locator("[inert]")).toHaveCount(0);
  });

  test("shuts on Escape, with the focus back on its button", async ({ page }) => {
    await menuButton(page).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(menuPanel(page).getByRole("link").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menuPanel(page)).toBeHidden();
    await expect(menuButton(page)).toBeFocused();
    await expect(page.locator("[inert]")).toHaveCount(0);
  });

  test("shuts as the window widens to a laptop's, and leaves the page in reach", async ({ page }) => {
    await menuButton(page).click();
    await expect(page.locator("main")).toHaveAttribute("inert", "");
    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(systemsButton(page)).toBeVisible();
    await expect(page.locator("[inert]")).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(menuPanel(page)).toBeHidden();
  });

  test("marks the page a visitor is on", async ({ page }) => {
    await menuButton(page).click();
    await expect(menuPanel(page).locator("[aria-current]")).toHaveText(guidesPage.title);
    await page.goto("/hair-patches/active");
    await menuButton(page).click();
    await expect(menuPanel(page).locator("[aria-current]")).toHaveText(header.systems);
  });

  // A visitor who has had their look is moved past the first step, and off the site's header, as the answer comes.
  test("shuts as the try-on moves on beneath it, and leaves the page in reach", async ({ page }) => {
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/api/tryon/look", async (route) => {
      await answered;
      await route.fulfill({ json: { job_id: "11111111-1111-4111-8111-111111111111", state: "expired" } });
    });
    await page.goto("/try");
    await menuButton(page).click();
    await expect(page.locator("main")).toHaveAttribute("inert", "");
    answer();
    await expect(page.locator('[data-screen="sent"]').getByRole("heading", { level: 1 })).toBeFocused();
    await expect(page.locator("[inert]")).toHaveCount(0);
    await expect(page.locator("header details[open]")).toHaveCount(0);
  });

  // The cookie bar, which asks on a first visit, waits beneath it.
  test.describe("on a first visit", () => {
    test.use({ consentBarAsks: true });

    test("lies over the cookie bar, which is there once it shuts", async ({ page }) => {
      const bar = page.locator("[data-consent-bar]");
      await expect(bar).toBeVisible();
      await menuButton(page).click();
      const signIn = menuPanel(page).getByRole("link", { name: header.signIn });
      expect(
        await signIn.evaluate((link) => {
          const { left, top, width, height } = link.getBoundingClientRect();
          return link.contains(document.elementFromPoint(left + width / 2, top + height / 2));
        }),
      ).toBe(true);
      await menuButton(page).click();
      await bar.getByRole("button", { name: siteCopy.consentBar.decline }).click();
      await expect(bar).toBeHidden();
    });
  });

  test.describe("under a finger", () => {
    test.use({ hasTouch: true, isMobile: true });

    test("keeps the page still while it is open, and its links go to their sections", async ({ page }) => {
      await page.goto("/");
      const scrolls = () => page.evaluate(() => getComputedStyle(document.documentElement).overflowY !== "hidden");
      expect(await scrolls()).toBe(true);
      await menuButton(page).tap();
      await expect(menuPanel(page)).toBeVisible();
      expect(await scrolls()).toBe(false);
      await menuPanel(page).getByRole("link", { name: siteCopy.faq.title }).tap();
      await expect(menuPanel(page)).toBeHidden();
      await expect
        .poll(() => page.evaluate(() => Math.round(document.getElementById("faq")?.getBoundingClientRect().top ?? 0)))
        .toBe(60);
      expect(await scrolls()).toBe(true);
    });
  });

  test.describe("without scripts", () => {
    test.use({ javaScriptEnabled: false });

    test("opens and shuts all the same", async ({ page }) => {
      await menuButton(page).click();
      await expect(menuPanel(page)).toBeVisible();
      await menuButton(page).click();
      await expect(menuPanel(page)).toBeHidden();
    });
  });

  // Nothing of the bar is cut off, nor drawn over another part of it: 277 px is a 360 px phone with its text at 130%.
  for (const width of [277, 320, 340, 360, 768, 1023]) {
    test(`leaves the lockup and Book clear of each other at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const parts = await page.locator("header > :visible, header > .menu > details > summary").evaluateAll((all) =>
        all
          .filter((part) => !part.matches(".menu"))
          .map((part) => part.getBoundingClientRect())
          .map(({ left, right }) => ({ left, right })),
      );
      expect(parts).toHaveLength(3);
      parts.forEach(({ left, right }, index) => {
        expect(left).toBeGreaterThanOrEqual(parts[index - 1]?.right ?? 0);
        expect(right).toBeLessThanOrEqual(width);
      });
      await menuButton(page).click();
      await expect(menuPanel(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(await wrappedButtons(page)).toEqual([]);
    });
  }
});
