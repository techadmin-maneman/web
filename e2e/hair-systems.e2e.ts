// The hair systems' pages (docs/decisions/0373-the-hair-system-pages.md): the range at /hair-patches, and a page each.

import type { Page } from "@playwright/test";
import { expect, test } from "./support.ts";
import { hairSystemPage, hairSystems, rangePage } from "../site/src/content/hair-systems.ts";
import * as siteCopy from "../site/src/content/site.ts";
import { againstOthers, detailsOf, fullName, givesAwayRows } from "../site/src/lib/hair-systems.ts";

const narrow = (page: Page) => (page.viewportSize()?.width ?? 0) <= 760;

/** The page's structured data, each block parsed. */
async function structuredData(page: Page): Promise<Record<string, unknown>[]> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  return blocks.map((block) => JSON.parse(block) as Record<string, unknown>);
}

test("the home page leads to the range, and the range to each hair system", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-section="range"] .lead a').click();
  await expect(page).toHaveURL(/\/hair-patches#side-by-side$/);
  await expect(page.getByRole("heading", { name: rangePage.sideBySide })).toBeInViewport();
  await page.goto("/hair-patches");
  await expect(page).toHaveTitle(rangePage.pageTitle);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteCopy.range.title);
  const cards = page.locator("main .cards a");
  expect(await cards.evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(
    hairSystems.map((system) => `/hair-patches/${system.slug}`),
  );
  // Which one is for you: an answer for each of the four.
  const answers = page.locator('[data-section="which"]').getByRole("link");
  await expect(answers).toHaveCount(4);
  await answers.filter({ hasText: hairSystems[1]?.pick ?? "" }).click();
  await expect(page).toHaveURL(/\/hair-patches\/active$/);
});

test("a laptop's page made as narrow as a phone's wakes its toggles then, and not before", async ({ page }) => {
  test.skip(narrow(page), "a phone has the toggles from the start");
  await page.goto("/hair-patches");
  const table = page.locator('[data-section="side-by-side"]');
  await table.scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  await expect(table.locator("astro-island")).toHaveAttribute("ssr", "");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.locator("astro-island")).not.toHaveAttribute("ssr", "");
  await table.getByRole("button", { name: hairSystems[3]?.name }).click();
  await expect(table.getByText("Twice a month").filter({ visible: true })).toBeVisible();
});

for (const system of hairSystems) {
  test.describe(fullName(system), () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`/hair-patches/${system.slug}`);
    });

    test("says what it is, how it's made, its details and who it is for, and books or tries on", async ({ page }) => {
      await expect(page).toHaveTitle(system.pageTitle);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(fullName(system));
      const top = page.locator('[data-section="hero"]');
      await expect(top).toContainText(system.madeFor);
      await expect(top.getByRole("img", { name: system.picture.alt })).toBeVisible();
      await expect(top.getByRole("link", { name: siteCopy.hero.book })).toHaveAttribute("href", "/book");
      await expect(top.getByRole("link", { name: siteCopy.hero.tryOn })).toHaveAttribute("href", "/try");
      await expect(page.locator('[data-section="made"] h3')).toHaveText(system.parts.map((part) => part.title));
      const details = page.locator('[data-section="details"]');
      await expect(details.locator("dt")).toHaveText(detailsOf(system).map((each) => each.label));
      await expect(details.locator("dd")).toHaveText(detailsOf(system).map((each) => each.value));
      await expect(details.getByRole("link", { name: hairSystemPage.details.more })).toHaveAttribute(
        "href",
        "/guides/hair-patch-materials",
      );
      const whoFor = page.locator('[data-section="who-for"]');
      for (const reason of system.chooseIf) await expect(whoFor.getByText(reason, { exact: true })).toBeVisible();
      expect(
        await whoFor.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
      ).toEqual(system.lookAt.map((other) => `/hair-patches/${other.slug}`));
      // No price before the consultation, and no Remy hair.
      await expect(page.locator("main")).not.toContainText(/\bRs\.|₹|\b[Rr]emy\b/);
    });

    test("is compared with a poor one and with the other three, itself last", async ({ page }) => {
      const away = page.locator('[data-section="gives-away"]');
      for (const cell of givesAwayRows(system).flatMap((row) => row.cells)) {
        await expect(away.getByText(cell).filter({ visible: true }).first()).toBeVisible();
      }
      // One poor hair system to set against ours: nothing to choose, so no toggles and no script.
      await expect(away.getByRole("button")).toHaveCount(0);
      await expect(away.locator("astro-island")).toHaveCount(0);

      const others = page.locator('[data-section="others"]');
      const { columns, rows } = againstOthers(system);
      if (narrow(page)) {
        await others.scrollIntoViewIfNeeded();
        await expect(others.locator("astro-island")).not.toHaveAttribute("ssr", "");
        const choices = others.getByRole("group", { name: hairSystemPage.others });
        await expect(choices.getByRole("button")).toHaveText(columns.slice(0, -1));
        await choices.getByRole("button", { name: columns[2] }).click();
        await expect(
          others
            .getByText(rows[1]?.cells[2] ?? "")
            .filter({ visible: true })
            .first(),
        ).toBeVisible();
      } else {
        const table = others.getByRole("table", { name: hairSystemPage.others });
        const heads = await table.getByRole("columnheader").allTextContents();
        expect(heads.map((head) => head.trim()).slice(1)).toEqual(columns);
        await expect(table.getByRole("row")).toHaveCount(rows.length + 1);
      }
      expect(
        await others.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
      ).toEqual(hairSystems.filter((each) => each !== system).map((each) => `/hair-patches/${each.slug}`));
    });

    test("tells search engines it is a product, with no price, its own questions and the way back", async ({
      page,
    }) => {
      const data = await structuredData(page);
      expect(data.map((block) => block["@type"])).toEqual(["Product", "FAQPage", "BreadcrumbList"]);
      expect(data[0]).toMatchObject({
        name: fullName(system),
        description: system.description,
        material: system.parts[0]?.title,
        brand: { "@type": "Brand", name: "Mane Man" },
        url: `https://maneman.in/hair-patches/${system.slug}`,
      });
      for (const key of ["offers", "review", "aggregateRating", "manufacturer"])
        expect(data[0]).not.toHaveProperty(key);
      expect(JSON.stringify(data)).not.toContain("\u00a0");
      const asked = system.questions.map((question) => question.q);
      expect((data[1]?.mainEntity as { name: string }[]).map((question) => question.name)).toEqual(asked);
      await expect(page.locator('[data-section="faq"] summary > span')).toHaveText(asked);
      expect(data[2]?.itemListElement).toHaveLength(3);
      // The picture it names is there to be fetched.
      const { pathname } = new URL(data[0]?.image as string);
      expect((await page.request.get(pathname)).ok()).toBe(true);
    });
  });
}

// Every row is ruled, as the rest of the site's are (docs/decisions/0373-the-hair-system-pages.md).
test.describe("every row stands between two lines", () => {
  for (const path of ["/hair-patches", ...hairSystems.map((system) => `/hair-patches/${system.slug}`)]) {
    test(`on ${path}`, async ({ page }) => {
      await page.goto(path);
      const unruled = await page.evaluate(() => {
        const shown = (element: Element) => element.checkVisibility();
        const ruled = (element: Element | null, side: "Top" | "Bottom"): boolean => {
          if (element === null) return false;
          const style = getComputedStyle(element);
          if (parseFloat(style[`border${side}Width`]) >= 1 && style[`border${side}Style`] === "solid") return true;
          // A row that is a link carries the line on the link.
          return element.children.length === 1 && ruled(element.firstElementChild, side);
        };
        const lists = document.querySelectorAll(
          "main [role=table], main dl, main ul.rows, main ul.reasons, main [class*=versus], main #faq .list",
        );
        return [...lists].filter(shown).flatMap((list) => {
          const rows = [...list.children].filter(shown);
          const [first] = rows;
          // A shared list's first and last lines are drawn by the box that holds it alone.
          const box = list.parentElement?.children.length === 1 ? list.parentElement : null;
          const edged = (side: "Top" | "Bottom") =>
            parseFloat(box ? getComputedStyle(box)[`border${side}Width`] : "0") >= 1;
          // A comparison's first row is its options' names, over a navy line; a phone's toggles stand just above theirs.
          const heads = first?.matches('[role=row], [class*="head"]') ?? false;
          const named = heads || list.closest('[class*="toggle"]') !== null;
          const open = named || edged("Top") || ruled(list, "Top") || (first !== undefined && ruled(first, "Top"));
          return [
            ...(open ? [] : [`above ${first?.textContent ?? ""}`]),
            ...rows
              .filter((row) => !ruled(row, "Bottom") && !(row === rows.at(-1) && edged("Bottom")))
              .map((row) => `beneath ${row.textContent}`),
          ];
        });
      });
      expect(unruled).toEqual([]);
    });
  }
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("a phone's range gives every hair system's rows, the first with a line above it", async ({ page }) => {
    test.skip(!narrow(page), "a laptop draws a table");
    await page.goto("/hair-patches");
    const lists = page.locator('[data-section="side-by-side"] dl');
    await expect(lists).toHaveCount(hairSystems.length);
    for (const list of await lists.all()) {
      await expect(list).toBeVisible();
      await expect(list.locator("..")).toHaveCSS("border-top-style", "solid");
    }
  });
});

test.describe("on a first visit", () => {
  test.use({ consentBarAsks: true });

  // On a small phone the bar would cover Book, or two of the range's hair systems.
  for (const path of ["/hair-patches", "/hair-patches/active"]) {
    test(`asks about cookies on ${path} once the hero has scrolled away, never over it`, async ({ page }) => {
      const bar = page.locator("[data-consent-bar]");
      await page.goto("/");
      await expect(bar).toBeVisible();

      await page.goto(path);
      await page.waitForLoadState("load");
      await expect(bar).toBeHidden();
      await page.locator("[data-section=hero]").evaluate((hero) => {
        window.scrollBy(0, hero.getBoundingClientRect().bottom + 1);
      });
      await expect(bar).toBeVisible();
    });
  }
});

test("a phone's bar waits for the top to go by, and gives way to a section's own button", async ({ page }) => {
  test.skip(!narrow(page), "the bar is a phone's");
  for (const path of ["/hair-patches", "/hair-patches/natural"]) {
    await page.goto(path);
    const bar = page.getByRole("navigation", { name: siteCopy.stickyBar.label });
    await expect(bar).toBeHidden();
    await page.locator('[data-section="gives-away"]').evaluate((section) => {
      section.scrollIntoView();
    });
    await expect(bar).toBeVisible();
    await page.locator('[data-section="closing"]').evaluate((section) => {
      section.scrollIntoView();
    });
    await expect(bar).toBeHidden();
  }
});
