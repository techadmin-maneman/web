// The footer (site/src/components/Footer.astro): its groups of links, the ways to reach us, and the company as the law has
// it named.
import type { Locator } from "@playwright/test";
import { expect, openFooterGroups, test } from "./support.ts";
import { axeViolations } from "./a11y.ts";
import * as siteCopy from "../site/src/content/site.ts";

const GROUPS = [
  siteCopy.header.systems,
  siteCopy.footer.columns.explore.title,
  siteCopy.footer.columns.areas.title,
  siteCopy.footer.columns.company.title,
];

/** How wide and how tall an icon's drawing is on the screen, its line's thickness with it. */
const drawnSize = (icon: Locator) =>
  icon.locator("path").evaluate((path: SVGPathElement) => {
    const { width, height } = path.getBBox();
    const { stroke, strokeWidth } = getComputedStyle(path);
    const line = stroke === "none" ? 0 : parseFloat(strokeWidth);
    const scale = path.getScreenCTM()?.a ?? 0;
    return [(width + line) * scale, (height + line) * scale];
  });

test("gives the number on WhatsApp, and beneath it to call, their marks one size", async ({ page }) => {
  await page.goto("/guides");
  const foot = page.locator("footer");
  const chat = foot.getByRole("link", { name: siteCopy.whatsapp.label });
  // Filled, as WhatsApp draws it, not in the icon set's line.
  const mark = chat.locator("svg");
  await expect(mark).toHaveAttribute("fill", "currentColor");
  await expect(mark).toHaveAttribute("stroke", "none");
  const call = foot.getByRole("link", { name: siteCopy.call.label });
  await expect(call).toHaveAttribute("href", siteCopy.call.href);
  await expect(chat).toHaveText(siteCopy.whatsapp.label);
  await expect(call).toHaveText(siteCopy.call.label);
  const [whatsapp, phone] = [await drawnSize(mark), await drawnSize(call.locator("svg"))];
  expect(whatsapp[0]).toBeCloseTo(phone[0] ?? 0, 0);
  expect(whatsapp[1]).toBeCloseTo(phone[1] ?? 0, 0);
  const [above, beneath] = [await chat.boundingBox(), await call.boundingBox()];
  expect(beneath?.x).toBe(above?.x);
  expect(beneath?.y).toBeGreaterThanOrEqual((above?.y ?? 0) + (above?.height ?? 0));
});

test("leads to the company's jobs and its pages elsewhere", async ({ page }) => {
  await page.goto("/guides");
  await openFooterGroups(page);
  for (const link of [...siteCopy.footer.columns.company.links, ...siteCopy.socialLinks.links]) {
    await expect(page.locator("footer").getByRole("link", { name: link.label, exact: true })).toHaveAttribute(
      "href",
      link.href,
    );
  }
});

test("folds its groups on a phone, each opening beneath its name, and sets them side by side on a laptop", async ({
  page,
}, testInfo) => {
  await page.goto("/guides");
  const groups = page.getByRole("navigation", { name: siteCopy.footer.pagesLabel });
  const folds = groups.locator("summary").filter({ visible: true });
  if (testInfo.project.name !== "390") {
    await expect(folds).toHaveCount(0);
    const tops = await groups
      .locator(".title")
      .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().top));
    expect(tops).toHaveLength(GROUPS.length);
    expect(new Set(tops).size).toBe(1);
    return;
  }
  await expect(folds).toHaveText(GROUPS);
  await expect(groups.getByRole("link")).toHaveCount(0);
  await folds.first().focus();
  await page.keyboard.press("Enter");
  await expect(groups.getByRole("link").first()).toHaveAttribute("href", "/hair-systems/essential");
  await page.keyboard.press("Tab");
  await expect(groups.getByRole("link").first()).toBeFocused();
  await folds.first().click();
  await expect(groups.getByRole("link")).toHaveCount(0);
});

test("breaks no accessibility rule with its groups open", async ({ page }) => {
  await page.goto("/guides");
  await openFooterGroups(page);
  expect(await axeViolations(page, (axe) => axe.include("footer"))).toEqual([]);
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("opens its groups all the same", async ({ page }) => {
    await page.goto("/guides");
    await openFooterGroups(page);
    await expect(page.locator("footer").getByRole("link", { name: siteCopy.footer.columns.areas.all })).toBeVisible();
  });
});

// The home page must name the company's number, its registered office and whom to complain to.
test("names the company as the law has it", async ({ page }) => {
  await page.goto("/");
  const line = page.locator("footer .registered");
  for (const words of [siteCopy.registered.name, siteCopy.registered.cin, siteCopy.registered.office])
    await expect(line).toContainText(words);
  await expect(line.getByRole("link", { name: siteCopy.registered.email })).toHaveAttribute(
    "href",
    `mailto:${siteCopy.registered.email}`,
  );
  // A person's name is never split between two lines.
  await page.setViewportSize({ width: 360, height: 740 });
  const officer = line.getByText(siteCopy.registered.officer);
  expect(await officer.evaluate((name) => name.getClientRects().length)).toBe(1);
  // The address then has a line to itself, pressed in a finger's height.
  const email = line.getByRole("link");
  await email.scrollIntoViewIfNeeded();
  const presses = await email.evaluate((link) => {
    const { left, top, width, height } = link.getBoundingClientRect();
    return [-21, 0, 21].map((from) =>
      link.contains(document.elementFromPoint(left + width / 2, top + height / 2 + from)),
    );
  });
  expect(presses).toEqual([true, true, true]);
});
