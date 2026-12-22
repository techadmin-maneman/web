// The guides and the cities page, their wording approved.

import { expect, test } from "./support.ts";
import * as guideCopy from "../site/src/content/guides.ts";
import * as siteCopy from "../site/src/content/site.ts";

const { guides } = guideCopy;

test("lists every guide, and each opens with its title, the way back and a way to book", async ({ page }) => {
  await page.goto("/guides");
  await expect(page.getByRole("heading", { level: 1, name: guideCopy.guidesPage.title })).toBeVisible();
  const [first] = guides;
  await expect(page.getByRole("link")).toContainText(guides.map((guide) => guide.title));
  if (first === undefined) return;

  await page.getByRole("link", { name: first.title }).click();
  await expect(page).toHaveURL(new RegExp(`/guides/${first.slug}$`));
  await expect(page.getByRole("heading", { level: 1, name: first.title })).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("link", { name: guideCopy.guidesPage.title, exact: true }),
  ).toHaveAttribute("href", "/guides");
  await expect(page.getByText(siteCopy.placeholderTag, { exact: true })).toHaveCount(0);
  for (const section of first.sections)
    await expect(page.getByRole("heading", { level: 2, name: section.heading })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: guideCopy.guidesPage.book })).toHaveAttribute(
    "href",
    "/book",
  );
});

test("a long guide's contents: each link a finger's height, between two rules, opening its section", async ({
  page,
}) => {
  const guide = guides.find((each) => each.sections.length >= 4);
  if (guide === undefined) throw new Error("no guide is long enough to open with its contents");
  await page.goto(`/guides/${guide.slug}`);
  const contents = page.getByRole("navigation", { name: guideCopy.guidesPage.contents });
  const links = contents.getByRole("link");
  await expect(links).toHaveText(guide.sections.map((section) => section.heading));
  const boxes = await links.evaluateAll((all) =>
    all.map((link) => ({ top: link.getBoundingClientRect().top, height: link.getBoundingClientRect().height })),
  );
  for (const [at, box] of boxes.entries()) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    const next = boxes[at + 1];
    if (next !== undefined) expect(next.top).toBeGreaterThanOrEqual(box.top + box.height - 0.5);
  }
  await links.last().click();
  await expect(page.getByRole("heading", { level: 2, name: guide.sections.at(-1)?.heading })).toBeInViewport();
});

// The chevron stood at the row's top, above the name's line.
for (const path of ["/guides", "/hair-patches"]) {
  test(`${path}: each row's chevron is level with its name`, async ({ page }) => {
    await page.goto(path);
    const rows = page.locator(".guides .row");
    await expect(rows.first()).toBeVisible();
    const apart = await rows.evaluateAll((all) =>
      all.map((row) => {
        const middle = (part: string) => {
          const box = row.querySelector(part)?.getBoundingClientRect();
          return box === undefined ? NaN : (box.top + box.bottom) / 2;
        };
        return middle("svg") - middle(".name");
      }),
    );
    for (const gap of apart) expect(Math.abs(gap)).toBeLessThan(1);
  });
}

test("a guide answers in short, compares side by side, and opens one question at a time", async ({ page }) => {
  const guide = guides.find((each) => each.sections.some((section) => section.compare !== undefined));
  const compare = guide?.sections.find((section) => section.compare !== undefined)?.compare;
  if (compare === undefined || guide?.questions === undefined || guide.inShort === undefined)
    throw new Error("no guide compares, asks and answers in short");
  await page.goto(`/guides/${guide.slug}`);
  await expect(
    page.getByRole("complementary", { name: guideCopy.guidesPage.inShort }).getByRole("listitem"),
  ).toHaveText([...guide.inShort]);
  for (const row of compare.rows)
    await expect(page.getByText(row.label, { exact: true }).filter({ visible: true })).toHaveCount(1);
  const [first, second] = guide.questions;
  if (first === undefined || second === undefined) throw new Error("a guide needs two questions");
  await expect(page.getByText(first.a)).toBeVisible();
  await page.getByText(second.q).click();
  await expect(page.getByText(second.a)).toBeVisible();
  await expect(page.getByText(first.a)).toBeHidden();
});

test("a guide's open question leaves the home page's space beneath its answer", async ({ page }) => {
  const guide = guides.find((each) => each.questions !== undefined);
  if (guide === undefined) throw new Error("no guide asks a question");
  const spaceBeneath = () =>
    page
      .locator("main details[open] .answer")
      .first()
      .evaluate((answer) => {
        const words = document.createRange();
        words.selectNodeContents(answer);
        const row = answer.closest("details")?.getBoundingClientRect().bottom ?? NaN;
        return row - words.getBoundingClientRect().bottom;
      });
  await page.goto("/");
  const home = await spaceBeneath();
  expect(home).toBeGreaterThan(8);
  await page.goto(`/guides/${guide.slug}`);
  // A guide's larger type shifts its last line by part of a pixel.
  expect(Math.abs((await spaceBeneath()) - home)).toBeLessThan(1);
});

// A term with a figure in it, or of four words, was left plain beside its neighbours.
test("sets each term a guide explains in bold, and no sentence", async ({ page }) => {
  const guide = guides.find((each) => each.slug === "hair-patch-materials");
  const [first] = guide?.sections ?? [];
  const last = guide?.sections.at(-1);
  if (guide === undefined || first === undefined || last === undefined) throw new Error("the materials guide is gone");
  await page.goto(`/guides/${guide.slug}`);
  const boldIn = (heading: string) =>
    page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: heading, exact: true }) })
      .locator("strong");
  const termsOf = (paragraphs: readonly string[]) => paragraphs.map((paragraph) => paragraph.split(": ")[0] ?? "");
  // The first opens with a sentence; the last is terms throughout.
  await expect(boldIn(first.heading)).toHaveText(termsOf(first.paragraphs.slice(1)));
  await expect(boldIn(last.heading)).toHaveText(termsOf(last.paragraphs));
});

// As built it names no city; the site's Worker writes in those ops serve (test/worker/site/site-worker-cities.test.ts).
test("says where we come, ready for the cities served, and sends a visitor to check their pincode", async ({
  page,
}) => {
  await page.goto("/areas");
  await expect(page.getByRole("heading", { level: 1, name: guideCopy.areasPage.title })).toBeVisible();
  const lead = page.getByText(guideCopy.areasPage.lead);
  await expect(lead).toHaveAttribute("data-cities", guideCopy.areasPage.cities);
  await expect(page.getByRole("link", { name: guideCopy.areasPage.check })).toHaveAttribute("href", "/book");
});

/** The page's structured data, each block parsed. */
async function structuredData(page: import("@playwright/test").Page): Promise<Record<string, unknown>[]> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  return blocks.map((block) => JSON.parse(block) as Record<string, unknown>);
}

// A guide was a title and sections with one button: no article, no date, no author, and no way to another guide.
test("a guide tells search engines it is an article, dated, by the company, with the way back home", async ({
  page,
}) => {
  const [first, second] = guides;
  if (first === undefined || second === undefined) return;
  await page.goto(`/guides/${first.slug}`);
  const data = await structuredData(page);
  expect(data.find((block) => block["@type"] === "Article")).toMatchObject({
    headline: first.title,
    datePublished: first.published,
    dateModified: first.updated,
    author: { "@type": "Organization", name: "Mane Man" },
  });
  const trail = data.find((block) => block["@type"] === "BreadcrumbList");
  expect(trail?.itemListElement).toHaveLength(3);
  const asked = data.find((block) => block["@type"] === "FAQPage") as { mainEntity: { name: string }[] } | undefined;
  expect(first.questions?.length).toBeGreaterThan(0);
  expect(asked?.mainEntity.map((question) => question.name)).toEqual(first.questions?.map((question) => question.q));
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "article");
  await expect(page).toHaveTitle(first.searchTitle ?? `${first.title} — Mane Man`);

  const related = page.getByRole("navigation", { name: guideCopy.guidesPage.related });
  await expect(related.getByRole("link", { name: second.title })).toHaveAttribute("href", `/guides/${second.slug}`);
  await expect(related.getByRole("link", { name: siteCopy.range.title })).toHaveAttribute("href", "/hair-patches");
  await expect(related.getByRole("link", { name: guideCopy.guidesPage.tryOn })).toHaveAttribute("href", "/try");
  await expect(related.getByRole("link", { name: guideCopy.guidesPage.questions })).toHaveAttribute("href", "/#faq");
});

// /areas was one page of five names, where a search for a hair system in a city found nothing of that city; then
// Gurgaon had two pages for one search, and its own had draft words (docs/decisions/0326-one-page-per-city.md).
test("each city has its full page, linked from /areas, its areas left for the Worker to list", async ({ page }) => {
  await page.goto("/areas");
  const city = "Gurgaon";
  const title = guideCopy.cityPage.title.replace("{city}", city);
  const words = guideCopy.cityWords[city];
  const cities = page.getByRole("navigation", { name: guideCopy.areasPage.cityPages });
  // Each row names its city, so the Worker leaves out one served nowhere (site/src/worker.ts, UnservedLeftOut).
  await expect(cities.locator("li:not([data-city])")).toHaveCount(0);
  await cities.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(/\/areas\/gurgaon$/);
  if (words === undefined) throw new Error("Gurgaon has no words of its own");
  await expect(page).toHaveTitle(words.pageTitle);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(words.heading);
  await expect(page.getByText(words.body, { exact: true })).toBeVisible();
  // A search may call the city by its other name.
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", words.description);
  await expect(page.getByText(guideCopy.cityPage.area.replace("{city}", city), { exact: true })).toBeVisible();
  // Built hidden and empty: the Worker lists the areas served there, and shows them.
  const areas = page.locator(`[data-city-areas="${city}"]`);
  await expect(areas).toBeHidden();
  await expect(areas.locator(".about")).toHaveText([...words.about]);
  await expect(areas.locator(`ul[data-areas-of="${city}"]`)).toHaveCount(1);
  await expect(areas.locator('a[href="/book"]')).toHaveText(guideCopy.cityPage.check);
  // The footer's link names its city too, so the Worker leaves it out once the city is served nowhere.
  await expect(page.locator(`footer a[data-city="${city}"]`)).toHaveAttribute("href", "/areas/gurgaon");
  // The home page's questions, which are the page's FAQ for search engines too, and nothing tagged.
  await expect(page.locator("#faq summary")).toHaveText(siteCopy.faq.items.map((item) => item.q));
  const data = await structuredData(page);
  expect(data.map((block) => block["@type"])).toEqual(["Organization", "LocalBusiness", "FAQPage", "BreadcrumbList"]);
  await expect(page.getByText(siteCopy.placeholderTag, { exact: true })).toHaveCount(0);
});

test("gives a city with no footage of its own the home page's hero, naming it, and no clients' films", async ({
  page,
}) => {
  await page.goto("/areas/noida");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    guideCopy.cityPage.description.replace("{searchCity}", "Noida"),
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteCopy.hero.title);
  await expect(page.locator('[data-section="areas"] .about')).toHaveCount(0);
  await expect(page.getByText(guideCopy.cityPage.area.replace("{city}", "Noida"), { exact: true })).toBeVisible();
  await expect(page.locator("[data-hero-video]")).toHaveAttribute("data-phone-film", /fit-film-phone/);
  await expect(page.locator('[data-section="films"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: siteCopy.founderFilm.play, exact: true })).toHaveCount(1);
});

test("the home page names the company and the site, with the company’s mark", async ({ page }) => {
  await page.goto("/");
  const data = await structuredData(page);
  expect(data.map((block) => block["@type"])).toEqual(["Organization", "WebSite", "LocalBusiness", "FAQPage"]);
  expect(data[0]).toMatchObject({
    logo: "https://maneman.in/logo-512.png",
    sameAs: siteCopy.socialLinks.links.map((link) => link.href),
  });
});
