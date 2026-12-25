// The home page and the chrome every page shares (docs/archive/feature-inventory.md, items 1–21).

import type { Locator, Page } from "@playwright/test";
import { expect, openFooterGroups, test, visit } from "./support.ts";
import { hairSystems } from "../site/src/content/hair-systems.ts";
import * as siteCopy from "../site/src/content/site.ts";

const narrow = (width: number | undefined) => (width ?? 0) <= 760;

/** Every film the page asks for from here on, filled in as it asks. */
function filmsFetched(page: Page): string[] {
  const films: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith(".mp4")) films.push(request.url());
  });
  return films;
}

/** A button's fill and edge. An outline is filled in the header's own white, its edge the navy. */
const outlineOf = (button: Locator) =>
  button.evaluate((link) => {
    const { backgroundColor, borderTopColor } = getComputedStyle(link);
    return [backgroundColor, borderTopColor];
  });
const OUTLINE = ["rgb(255, 255, 255)", "rgb(22, 35, 58)"];

test.describe("header", () => {
  // On a phone the button's full words ran into the wordmark.
  test("shows the mark and wordmark, and the free consultation, at every width", async ({ page }) => {
    await page.goto("/");
    const header = page.locator("header");
    await expect(header.getByRole("link", { name: siteCopy.header.homeLabel })).toHaveAttribute("href", "/");
    const book = narrow(page.viewportSize()?.width) ? siteCopy.header.bookShort : siteCopy.header.book;
    await expect(header.getByRole("link", { name: book, exact: true })).toHaveAttribute("href", "/book");
    const brand = await header.getByRole("link", { name: siteCopy.header.homeLabel }).boundingBox();
    const button = await header.getByRole("link", { name: book, exact: true }).boundingBox();
    expect((brand?.x ?? 0) + (brand?.width ?? 0)).toBeLessThan(button?.x ?? 0);
  });

  // The built pages are book.html and r.html, whose addresses the rule never matched, so both offered themselves.
  // On a phone the booking pages draw the client app's top bar in the header's place (ADR 0265).
  test("offers no Book a consultation on the booking pages themselves", async ({ page }) => {
    for (const path of ["/book", "/r/RM4K7P"]) {
      await page.goto(path);
      const home = page.locator("header").getByRole("link", { name: siteCopy.header.homeLabel });
      if (narrow(page.viewportSize()?.width)) await expect(home).toBeHidden();
      else await expect(home).toBeVisible();
      await expect(page.locator('header a[href="/book"]'), path).toHaveCount(0);
      await expect(page.locator('main a[href="/book"]'), path).toHaveCount(0);
    }
  });

  // The page's own filled button is the one on the screen (ADR 0266).
  test("draws its Book as an outline", async ({ page }) => {
    await page.goto("/");
    const book = narrow(page.viewportSize()?.width) ? siteCopy.header.bookShort : siteCopy.header.book;
    const button = page.locator("header").getByRole("link", { name: book, exact: true });
    await expect.poll(() => outlineOf(button)).toEqual(OUTLINE);
  });

  // The client app answers locally, so its sign-in is offered (site/src/lib/app-link.ts).
  test("offers Sign in to the client app, in a phone's menu", async ({ page }) => {
    await page.goto("/");
    const header = page.locator("header");
    if (narrow(page.viewportSize()?.width)) await header.getByLabel(siteCopy.header.menu.label).click();
    const signIn = header.getByRole("link", { name: siteCopy.header.signIn });
    await expect(signIn).toBeVisible();
    await expect(signIn).toHaveAttribute("href", /^http:\/\/app\.localhost:\d+$/);
  });

  test("scrolls a section link to its section, 72 px below the top", async ({ page }) => {
    test.skip(narrow(page.viewportSize()?.width), "the links are hidden below 760 px");
    await page.goto("/");
    await page.locator("header").getByRole("link", { name: siteCopy.whatItIs.title }).click();
    await expect
      .poll(() => page.evaluate(() => Math.round(document.getElementById("what")?.getBoundingClientRect().top ?? 0)))
      .toBe(72);
  });

  test("goes home first from another page, then to the section", async ({ page }) => {
    test.skip(narrow(page.viewportSize()?.width), "the links are hidden below 760 px");
    await page.goto("/privacy");
    await page.locator("header").getByRole("link", { name: siteCopy.faq.title }).click();
    await expect(page).toHaveURL(/\/#faq$/);
    await expect
      .poll(() => page.evaluate(() => Math.round(document.getElementById("faq")?.getBoundingClientRect().top ?? 0)))
      .toBe(72);
  });
});

// A laptop's /book and /try are a flow of their own: the lockup and the way back, no footer (ADR 0265). A phone's
// /book and /try draw their own top bar and no footer at all. The try-on's first step keeps the site's header (ADR 0371).
test.describe("the flow's bar", () => {
  for (const path of ["/book", "/try?state=looks"]) {
    test(`on ${path} leads back to the site, with no footer on a laptop`, async ({ page }) => {
      await visit(page, path);
      const header = page.locator("header");
      const back = header.getByRole("link", { name: siteCopy.tryOn.backToSite });
      if (narrow(page.viewportSize()?.width)) {
        await expect(back).toBeHidden();
        await expect(page.getByRole("link", { name: siteCopy.tryOn.backToSite })).toHaveAttribute("href", "/");
        await expect(page.locator("footer")).toHaveCount(0);
      } else {
        await expect(back).toHaveAttribute("href", "/");
        await expect(header.getByRole("link", { name: siteCopy.header.signIn })).toBeHidden();
        await expect(header.locator("summary").filter({ visible: true })).toHaveCount(0);
        await expect(page.locator("footer")).toBeHidden();
      }
    });
  }

  test("on /try offers the free consultation as an outline", async ({ page }) => {
    test.skip(narrow(page.viewportSize()?.width), "a phone's /try draws its own top bar");
    await visit(page, "/try?state=looks");
    const book = page.locator("header").getByRole("link", { name: siteCopy.header.bookShort });
    await expect(book).toHaveAttribute("href", "/book");
    await expect.poll(() => outlineOf(book)).toEqual(OUTLINE);
  });
});

// While the cookie bar asks, a flow with no footer below its form, a laptop's or a phone's /book, keeps the bar's room
// beneath it; a phone's step button waits there in place of being pinned at the foot, so the bar covers neither.
test.describe("the cookie bar on a flow", () => {
  test.use({ consentBarAsks: true });

  test("leaves the form's last button above it", async ({ page }) => {
    await visit(page, "/book");
    const bar = page.getByRole("region", { name: siteCopy.consentBar.label });
    await expect(bar).toBeVisible();
    // At once: the site scrolls smoothly, and the measure would be taken mid-way.
    await page.evaluate(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    });
    const form = page.locator("main form").last();
    const formBottom = await form.evaluate((element) => element.getBoundingClientRect().bottom);
    const barTop = await bar.evaluate((element) => element.getBoundingClientRect().top);
    expect(formBottom).toBeLessThanOrEqual(barTop);
  });
});

test.describe("sticky bar and footer", () => {
  // The bar is a phone's: on a wider screen the header's own button books.
  test("appear on the home page, the bar on a phone once the hero has gone by", async ({ page }, testInfo) => {
    await page.goto("/");
    const bar = page.getByRole("link", { name: siteCopy.stickyBar.whatsappLabel });
    await expect(bar).toBeHidden();
    await page.locator('[data-section="range"]').evaluate((section) => {
      section.scrollIntoView();
    });
    if (testInfo.project.name === "390") await expect(bar).toBeVisible();
    else await expect(bar).toBeHidden();
    // Call beside WhatsApp, on the bar as everywhere the site asks a visitor to message us (ADR 0344).
    if (testInfo.project.name === "390") {
      const call = page.getByRole("link", { name: siteCopy.stickyBar.callLabel, exact: true });
      await expect(call).toBeVisible();
      await expect(call).toHaveAttribute("href", siteCopy.call.href);
    }
    if (testInfo.project.name === "390") {
      // A section's own filled button on the screen sends the bar down, so one filled button shows (ADR 0266).
      await page
        .locator("main [data-filled]")
        .filter({ visible: true })
        .first()
        .evaluate((button) => {
          button.scrollIntoView({ block: "center" });
        });
      await expect(bar).toBeHidden();
    }
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expect(bar).toBeHidden();
    await expect(page.locator("footer")).toBeVisible();
    await expect(page.locator("footer")).toContainText(siteCopy.registered.name);
    await openFooterGroups(page);
    await expect(page.locator("footer").getByRole("link", { name: siteCopy.faq.title, exact: true })).toHaveAttribute(
      "href",
      "/#faq",
    );
    // The closing band above it is the last call (ADR 0263).
    await expect(page.locator('footer a[href="/book"]')).toHaveCount(0);
  });

  // Elsewhere the foot is the same, without the sticky bar: away from the home page a phone once had nothing to lead
  // anywhere but home and /book (docs/decisions/0326-one-page-per-city.md). The flows, /book and /try, have no foot
  // at all (the flow's bar, above).
  for (const path of ["/privacy", "/guides"]) {
    test(`are the full foot on ${path}, with no sticky bar`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("footer")).toBeVisible();
      await expect(page.getByRole("link", { name: siteCopy.stickyBar.whatsappLabel })).toHaveCount(0);
      await expect(page.locator("footer")).toHaveCount(1);
      await expect(page.locator("footer")).toContainText(siteCopy.registered.name);
      await expect(page.locator('footer a[href="/terms"]')).toHaveCount(1);
    });
  }

  test("the foot leads to the other pages and to each city's, from a phone too", async ({ page }) => {
    await page.goto("/privacy");
    await openFooterGroups(page);
    const pages = page.getByRole("navigation", { name: siteCopy.footer.pagesLabel });
    const { explore, areas } = siteCopy.footer.columns;
    for (const link of [
      ...hairSystems.map(({ name, slug }) => ({ label: name, href: `/hair-patches/${slug}` })),
      ...explore.links,
    ]) {
      await expect(pages.getByRole("link", { name: link.label, exact: true })).toHaveAttribute("href", link.href);
    }
    await expect(pages.getByRole("link", { name: "Gurgaon", exact: true })).toHaveAttribute("href", "/areas/gurgaon");
    await expect(pages.getByRole("link", { name: areas.all, exact: true })).toHaveAttribute("href", "/areas");
    await pages.getByRole("link", { name: areas.all, exact: true }).click();
    await expect(page).toHaveURL(/\/areas$/);
  });
});

test.describe("skip link", () => {
  test("is the first stop, out of sight until focused, and moves the focus past the header", async ({ page }) => {
    await page.goto("/privacy");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: siteCopy.header.skip });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.querySelector("main")?.contains(document.activeElement))).toBe(true);
  });

  test("the hero keeps 72 px for the bar", async ({ page }) => {
    await page.goto("/");
    const padding = await page
      .locator('[data-section="hero"]')
      .evaluate((hero) => getComputedStyle(hero).paddingBottom);
    expect(padding).toBe("72px");
  });

  // The bar sat outside every landmark, and at 1440 its button ran 1,350 px across the screen.
  test("the bar is a landmark, and its button keeps to a phone’s width", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "390", "the bar is a phone's");
    await page.goto("/");
    await page.locator('[data-section="range"]').evaluate((section) => {
      section.scrollIntoView();
    });
    const book = page
      .getByRole("navigation", { name: siteCopy.stickyBar.label })
      .getByRole("link", { name: siteCopy.header.bookShort });
    await expect(book).toBeVisible();
    expect((await book.boundingBox())?.width ?? 0).toBeLessThanOrEqual(480);
  });
});

test.describe("WhatsApp", () => {
  test("every touchpoint opens wa.me with the business number", async ({ page }) => {
    await page.goto("/");
    const links = page.locator('a[href^="https://wa.me/"]');
    await expect(links).toHaveCount(4); // the header's menu, the sticky bar, the footer, the FAQ intro
    for (const href of await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")))) {
      expect(href).toBe("https://wa.me/919034572990");
    }
  });
});

test.describe("hash routes from v2", () => {
  test("/#tryon goes to /try", async ({ page }) => {
    await page.goto("/#tryon");
    await expect(page).toHaveURL(/\/try$/);
  });

  test("/#book goes to /book", async ({ page }) => {
    await page.goto("/#book");
    await expect(page).toHaveURL(/\/book$/);
  });
});

test.describe("home sections", () => {
  // The redesign's order (ADR 0263): the "own table" line closes How it works rather than standing alone.
  test("are all there, in order", async ({ page }) => {
    await page.goto("/");
    const order = await page.locator("main > [data-section]").evaluateAll((all) => all.map((el) => el.dataset.section));
    expect(order).toEqual([
      "hero",
      "results",
      "what",
      "norwood",
      "comparison",
      "teaser",
      "how",
      "range",
      "guarantee",
      "faq",
      "closing",
    ]);
  });

  // Book first and gold, the hero's one filled button; Try beside it or under it as an outline (ADR 0264).
  test("hero calls to action: Book first and filled, then Try, to /book and /try", async ({ page }) => {
    await page.goto("/");
    const actions = page.locator('[data-section="hero"] .actions a');
    await expect(actions).toHaveText([siteCopy.hero.book, siteCopy.hero.tryOn]);
    await expect(actions.nth(0)).toHaveAttribute("href", "/book");
    await expect(actions.nth(1)).toHaveAttribute("href", "/try");
    const ground = (index: number) => actions.nth(index).evaluate((link) => getComputedStyle(link).backgroundColor);
    expect(await ground(0)).toBe("rgb(201, 163, 99)");
    expect(await ground(1)).toBe("rgba(0, 0, 0, 0)");
  });

  // The area and Pause sit at the hero's top corners, on the page's column as the words are (ADR 0264).
  // A phone's browser with its bars showing leaves the hero less than the board's 692 px: the words keep below the
  // area line and Pause rather than run under them.
  test("the hero's words keep clear of its top corners on a short screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto("/");
    const hero = page.locator('[data-section="hero"]');
    const line = await hero.locator(".sequence").boundingBox();
    const area = await hero.getByText(siteCopy.hero.area, { exact: true }).boundingBox();
    const pause = await hero.getByRole("button", { name: siteCopy.hero.pause }).boundingBox();
    const top = Math.max((area?.y ?? 0) + (area?.height ?? 0), (pause?.y ?? 0) + (pause?.height ?? 0));
    expect(line?.y ?? 0).toBeGreaterThanOrEqual(top);
  });

  test("the hero's area line and Pause keep to the page's column", async ({ page }) => {
    await page.goto("/");
    const hero = page.locator('[data-section="hero"]');
    await expect(hero.getByText(siteCopy.hero.area, { exact: true })).toBeVisible();
    const area = await hero.getByText(siteCopy.hero.area, { exact: true }).boundingBox();
    const title = await hero.getByRole("heading", { level: 1 }).boundingBox();
    const pause = await hero.getByRole("button", { name: siteCopy.hero.pause }).boundingBox();
    const book = await hero.getByRole("link", { name: siteCopy.hero.book }).boundingBox();
    expect(Math.round(area?.x ?? -1)).toBe(Math.round(title?.x ?? 0));
    expect(Math.round(book?.x ?? -1)).toBe(Math.round(title?.x ?? 0));
    const width = page.viewportSize()?.width ?? 0;
    const column = await hero.locator(".content").evaluate((content) => {
      const style = getComputedStyle(content);
      return content.getBoundingClientRect().right - parseFloat(style.paddingRight);
    });
    expect(Math.round((pause?.x ?? 0) + (pause?.width ?? 0))).toBe(Math.round(Math.min(column, width)));
  });

  // The film plays by itself where it may; Pause stops it with the line, and Play starts it again (WCAG 2.2.2). The
  // browser here cannot decode the film, so what the page asks of it is what is checked.
  test("the hero's Pause stops the film it started, and Play starts it again", async ({ page }) => {
    await page.addInitScript(() => {
      const asked: string[] = [];
      Object.assign(window, { filmAsked: asked });
      HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
        asked.push("play");
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause = function pause() {
        asked.push("pause");
      };
    });
    await page.goto("/");
    const asked = () => page.evaluate(() => (window as unknown as { filmAsked: string[] }).filmAsked.join(" "));
    await expect.poll(asked).toBe("play");
    await page.getByRole("button", { name: siteCopy.hero.pause }).click();
    await expect.poll(asked).toBe("play pause");
    await page.getByRole("button", { name: siteCopy.hero.play }).click();
    await expect.poll(asked).toBe("play pause play");
    await expect(page.getByRole("button", { name: siteCopy.hero.pause })).toBeVisible();
  });

  test("the hero’s opening line is read whole, once, and turns one phrase at a time until paused", async ({ page }) => {
    await page.goto("/");
    const line = page.locator('[data-section="hero"] .sequence');
    await expect(line).toHaveText(siteCopy.hero.sequence.join(" "));
    // Polite, and its words never change as it turns, so nothing is said again (ADR 0264).
    await expect(line).toHaveAttribute("aria-live", "polite");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteCopy.hero.title);
    const phrases = line.locator(".phrase");
    await expect(phrases.nth(0)).toHaveClass(/\bon\b/);
    // Long enough to read: still the first a second and a half in, then the second.
    await page.waitForTimeout(1_500);
    await expect(phrases.nth(0)).toHaveClass(/\bon\b/);
    await expect(phrases.nth(1)).toHaveClass(/\bon\b/, { timeout: 5_000 });
    await page.getByRole("button", { name: siteCopy.hero.pause }).click();
    const shown = await line.locator(".phrase.on").textContent();
    await page.waitForTimeout(3_500);
    await expect(line.locator(".phrase.on")).toHaveText(shown ?? "");
  });

  // Every phone downloaded the 2.3 MB film.
  test("the hero footage is muted, looped, inline, and the screen’s own cut once it plays", async ({ page }) => {
    await page.goto("/");
    const video = page.locator("[data-hero-video]");
    await expect(video).toHaveAttribute("preload", "none");
    await expect(video).toHaveAttribute("playsinline", "");
    await expect(video).toHaveAttribute("loop", "");
    expect(await video.evaluate((element: HTMLVideoElement) => element.muted)).toBe(true);
    const phone = (page.viewportSize()?.width ?? 0) <= 600;
    await expect(video).toHaveAttribute("src", phone ? /\/fit-film-phone\.[^/]+\.mp4$/ : /\/fit-film\.[^/]+\.mp4$/);
  });

  // Nothing on the home page is the design's material any more; the Norwood scale, made with an AI tool, says so.
  test("tags nothing as Placeholder, and the Norwood scale as an illustration", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText(siteCopy.heroFootage.tag)).toHaveCount(0);
    await expect(page.locator(".label", { hasText: /^Placeholder$/ })).toHaveCount(0);
    // On the restored picture on a phone, beneath its line on a laptop: said once wherever it shows.
    await expect(
      page
        .locator('[data-section="norwood"]')
        .getByText(siteCopy.illustrationTag, { exact: true })
        .filter({ visible: true }),
    ).toHaveCount(1);
  });

  // A strip of small pairs read poorly at both widths: one large pair at a time, on the compare, with its line.
  test("results: one pair at a time on the compare, its line, and the arrows to the rest", async ({ page }) => {
    await page.goto("/");
    const results = page.locator('[data-section="results"]');
    await expect(results.getByRole("heading", { level: 2 })).toHaveText(siteCopy.results.title);
    const [first, second, , last] = siteCopy.resultPairs.pairs;
    await expect(results.getByText(first?.caption ?? "")).toBeVisible();
    await expect(results.getByText("1 of 4")).toBeVisible();
    await expect(results.getByRole("slider", { name: siteCopy.results.sliderLabel })).toBeVisible();
    await expect(results.getByRole("img", { name: first?.after.alt ?? "" })).toBeVisible();

    // It hydrates once in view.
    await results.scrollIntoViewIfNeeded();
    await expect(results.locator("astro-island")).not.toHaveAttribute("ssr", "");
    await results.getByRole("button", { name: siteCopy.results.next }).click();
    await expect(results.getByText(second?.caption ?? "")).toBeVisible();
    await expect(results.getByText("2 of 4")).toBeVisible();

    // Round from the first to the last. Every pair is a client's own, so none is tagged as an illustration.
    await results.getByRole("button", { name: siteCopy.results.previous }).click();
    await results.getByRole("button", { name: siteCopy.results.previous }).click();
    await expect(results.getByText(last?.caption ?? "")).toBeVisible();
    await expect(results.getByText(siteCopy.illustrationTag, { exact: true })).toHaveCount(0);
  });

  test("Norwood on a laptop: the five stages we fit and a hairline restored in a row, then Book", async ({ page }) => {
    test.skip(narrow(page.viewportSize()?.width), "a phone chooses a stage");
    await page.goto("/");
    const norwood = page.locator('[data-section="norwood"]');
    await expect(norwood.locator(".row > li .name")).toHaveText([
      ...siteCopy.norwood.stages.map((stage) => stage.name),
      siteCopy.norwood.restored,
    ]);
    await expect(norwood.getByRole("group", { name: siteCopy.norwood.picker })).toBeHidden();
    const book = norwood.getByRole("link", { name: siteCopy.norwood.book }).filter({ visible: true });
    await expect(book).toHaveAttribute("href", "/book");
  });

  // A phone chose from five small cards; now a stage at a time beside the hairline restored (ADR 0263).
  test("Norwood on a phone: a stage chosen above its picture, the restored one beside it", async ({ page }) => {
    test.skip(!narrow(page.viewportSize()?.width), "a laptop shows the row");
    await page.goto("/");
    const norwood = page.locator('[data-section="norwood"]');
    await norwood.scrollIntoViewIfNeeded();
    await expect(norwood.locator("astro-island")).not.toHaveAttribute("ssr", "");
    const picker = norwood.getByRole("group", { name: siteCopy.norwood.picker });
    const third = siteCopy.norwood.stages[0];
    const fifth = siteCopy.norwood.stages[2];
    if (third === undefined || fifth === undefined) throw new Error("the stages");
    const named = (stage: { numeral: string; name: string }) =>
      siteCopy.norwood.pickerOption.replace("{numeral}", stage.numeral).replace("{name}", stage.name);
    await expect(picker.getByRole("button")).toHaveCount(5);
    await expect(picker.getByRole("button", { name: named(third) })).toHaveAttribute("aria-pressed", "true");
    await expect(norwood.getByText(third.name, { exact: true }).filter({ visible: true })).toBeVisible();
    await picker.getByRole("button", { name: named(fifth) }).click();
    await expect(picker.getByRole("button", { name: named(fifth) })).toHaveAttribute("aria-pressed", "true");
    await expect(picker.getByRole("button", { name: named(third) })).toHaveAttribute("aria-pressed", "false");
    await expect(norwood.getByText(fifth.name, { exact: true }).filter({ visible: true })).toBeVisible();
    // The restored hairline stays beside whichever stage is chosen.
    await expect(norwood.getByText(siteCopy.norwood.restored, { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(norwood.locator(".row")).toBeHidden();
  });

  test("comparison: seven rows, a yes or a no written in words", async ({ page }) => {
    test.skip(narrow(page.viewportSize()?.width), "a phone has the toggles");
    await page.goto("/");
    const table = page.getByRole("table", { name: siteCopy.comparison.title });
    await expect(table.getByRole("row")).toHaveCount(8);
    // "Surgery" ticked the transplant, so at a glance surgery read as the plus.
    const surgery = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "No surgery" }) });
    await expect(surgery.getByRole("cell")).toHaveText([
      siteCopy.comparison.no,
      siteCopy.comparison.yes,
      siteCopy.comparison.yes,
    ]);
    const effects = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Side effects" }) });
    await expect(effects.getByRole("cell")).toHaveText([
      "Surgical risks",
      "Long-term side effects",
      "Nothing implanted or swallowed",
    ]);
  });

  // The cards to swipe became toggles above their rows on a phone (ADR 0263); a laptop keeps the table.
  test("comparison: toggles above their rows on a phone, a table on a laptop", async ({ page }) => {
    await page.goto("/");
    const phone = narrow(page.viewportSize()?.width);
    const { title } = siteCopy.comparison;
    await expect(page.getByRole("group", { name: title })).toBeVisible({ visible: phone });
    await expect(page.getByRole("table", { name: title })).toBeVisible({ visible: !phone });
    if (!phone) return;
    const comparison = page.locator('[data-section="comparison"]');
    await comparison.scrollIntoViewIfNeeded();
    await expect(comparison.locator("astro-island")).not.toHaveAttribute("ssr", "");
    const against = comparison.getByRole("group", { name: siteCopy.comparison.title });
    const [transplant, medication, ours] = siteCopy.comparison.columns;
    await expect(against.getByRole("button", { name: transplant })).toHaveAttribute("aria-pressed", "true");
    await expect(comparison.getByText("Surgical risks").filter({ visible: true })).toBeVisible();
    await expect(comparison.getByText("Nothing implanted or swallowed").filter({ visible: true })).toBeVisible();
    await against.getByRole("button", { name: medication }).click();
    await expect(against.getByRole("button", { name: medication })).toHaveAttribute("aria-pressed", "true");
    await expect(comparison.getByText("Long-term side effects").filter({ visible: true })).toBeVisible();
    await expect(comparison.getByText(ours ?? "", { exact: true }).filter({ visible: true })).toBeVisible();
  });

  // A finger's 44 px for every choice, inside the track's own edge (the brief, "Accessibility").
  test("the phone's choices are each 44 px tall", async ({ page }) => {
    test.skip(!narrow(page.viewportSize()?.width), "a laptop draws no choices");
    await page.goto("/");
    for (const [section, label] of [
      ["norwood", siteCopy.norwood.picker],
      ["comparison", siteCopy.comparison.title],
    ] as const) {
      const block = page.locator(`[data-section="${section}"]`);
      await block.scrollIntoViewIfNeeded();
      const buttons = block.getByRole("group", { name: label }).getByRole("button");
      await expect(buttons.first()).toBeVisible();
      for (const height of await buttons.evaluateAll((all) =>
        all.map((button) => button.getBoundingClientRect().height),
      )) {
        expect(height).toBeGreaterThanOrEqual(44);
      }
    }
  });

  // The founder's words are never trimmed: the rest of the note unfolds in place, every word in the page.
  test("the founder's note shows its first paragraph and unfolds the rest", async ({ page }) => {
    await page.goto("/");
    const founder = page.locator('[data-section="founder"]');
    const [first, second, , last] = siteCopy.founderNote.paragraphs;
    await expect(founder.getByText(first ?? "")).toBeVisible();
    await expect(founder.getByText(second ?? "")).toBeHidden();
    await expect(founder.getByText(last ?? "")).toBeAttached();
    await founder.getByText(siteCopy.founderNote.more, { exact: true }).click();
    await expect(founder.locator("details")).toHaveAttribute("open", "");
    await expect(founder.getByText(second ?? "")).toBeVisible();
    await expect(founder.getByText(last ?? "")).toBeVisible();
  });

  test("the teaser slider starts at 46% and moves with the keyboard", async ({ page }) => {
    await page.goto("/");
    const slider = page.getByRole("slider", { name: siteCopy.tryOnTeaser.sliderLabel });
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toHaveValue("46");
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("47");
    await expect(page.getByRole("link", { name: siteCopy.tryOnTeaser.start })).toHaveAttribute("href", "/try");
  });

  // Nothing books a phone call, so no step promises one.
  test("how it works: three numbered steps, from the consultation at home", async ({ page }) => {
    await page.goto("/");
    const steps = page.locator('[data-section="how"] ol > li');
    await expect(steps).toHaveCount(3);
    await expect(steps.locator("h3")).toHaveText(["Demo at home", "The first fit", "Regular service visits"]);
  });

  // The table is on /hair-patches alone (ADR 0380).
  test("the range: a photo card for each of the four, opening its page, two across on a phone", async ({ page }) => {
    await page.goto("/");
    const range = page.locator('[data-section="range"]');
    await range.scrollIntoViewIfNeeded();
    await expect(page.getByRole("table", { name: siteCopy.range.title })).toHaveCount(0);
    const cards = range.locator(".cards a");
    await expect(cards.locator(".name")).toHaveText(hairSystems.map((system) => system.name));
    await expect(cards.locator(".made-for")).toHaveText(hairSystems.map((system) => system.madeFor));
    for (const photo of await cards.locator("img").all()) {
      await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    const tops = await cards.evaluateAll((all) => all.map((card) => Math.round(card.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(narrow(page.viewportSize()?.width) ? 2 : 1);
    await cards.filter({ hasText: "Natural" }).click();
    await expect(page).toHaveURL(/\/hair-patches\/natural$/);
  });

  // The site gives no prices (ADR 0103).
  test("gives no price of ours: no prices section, and nothing for the Worker to fill", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('[data-section="prices"]')).toHaveCount(0);
    await expect(page.locator("[data-price]")).toHaveCount(0);
    await expect(page.locator('[data-section="comparison"]')).toContainText("Quoted free, before anything is fitted");
  });

  test("FAQ: ten questions, the first open, one open at a time", async ({ page }) => {
    await page.goto("/");
    const items = page.locator('[data-section="faq"] details');
    await expect(items).toHaveCount(10);
    await expect(items.nth(0)).toHaveAttribute("open", "");
    await items.nth(3).locator("summary").click();
    await expect(items.nth(3)).toHaveAttribute("open", "");
    await expect(items.nth(0)).not.toHaveAttribute("open", "");
  });

  test("the closing band books a free consultation", async ({ page }) => {
    await page.goto("/");
    const closing = page.locator('[data-section="closing"]');
    await expect(closing).toContainText(siteCopy.closing.title);
    await expect(closing.getByRole("link", { name: siteCopy.hero.book })).toHaveAttribute("href", "/book");
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the hero’s opening line shows its last phrase alone, still", async ({ page }) => {
    await page.goto("/");
    const phrases = page.locator('[data-section="hero"] .phrase');
    await expect(phrases).toHaveCount(5);
    await expect(phrases.first()).toHaveCSS("opacity", "0");
    await expect(phrases.last()).toHaveCSS("opacity", "1");
    await page.waitForTimeout(3_500);
    await expect(phrases.last()).toHaveCSS("opacity", "1");
  });

  // A phone that never played the film still downloaded 1.4 MB of it.
  test("the hero footage stays paused, none of it is fetched, and scrolling is instant", async ({ page }) => {
    const films = filmsFetched(page);
    await page.goto("/");
    // The footage is started, if at all, by the page's load event: a frame after it, that has happened.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(await page.locator("[data-hero-video]").evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
    expect(films).toEqual([]);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe("auto");
    // Paused already, so the control offers to play it.
    await expect(page.getByRole("button", { name: siteCopy.hero.play })).toBeVisible();
  });
});

test.describe("a visitor saving data", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "connection", {
        get: () => ({ saveData: true, effectiveType: "4g" }),
      });
    });
  });

  // The film cost a phone on prepaid data 2.3 MB before the visitor chose anything. The words cost nothing, so they
  // still turn, and Pause stops them.
  test("the hero footage waits for Play, and fetches nothing until then", async ({ page }) => {
    const films = filmsFetched(page);
    await page.goto("/");
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const video = page.locator("[data-hero-video]");
    expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
    expect(films).toEqual([]);

    await page.getByRole("button", { name: siteCopy.hero.pause }).click();
    expect(films).toEqual([]);
    await page.getByRole("button", { name: siteCopy.hero.play }).click();
    await expect(page.getByRole("button", { name: siteCopy.hero.pause })).toBeVisible();
    await expect(video).toHaveAttribute("src", /\.mp4$/);
  });
});

// A phone without scripts loses nothing (ADR 0263): every stage, and every option's rows, are the page's own.
test.describe("the home page's choices without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("show every stage and every option's rows on a phone", async ({ page }) => {
    test.skip(!narrow(page.viewportSize()?.width), "a laptop shows the row and the tables");
    await page.goto("/");
    const norwood = page.locator('[data-section="norwood"]');
    for (const stage of siteCopy.norwood.stages) {
      await expect(norwood.getByText(stage.name, { exact: true }).filter({ visible: true })).toBeVisible();
    }
    await expect(norwood.getByRole("group", { name: siteCopy.norwood.picker })).toBeHidden();
    const comparison = page.locator('[data-section="comparison"]');
    await expect(comparison.getByText("Surgical risks").filter({ visible: true })).toBeVisible();
    await expect(comparison.getByText("Long-term side effects").filter({ visible: true })).toBeVisible();
  });
});

// A phone that arrives at a section from another page, as the footer's and the guides' links send it, stops at the
// section: the choices take their one-option shape from the first paint, so nothing above it shrinks as the page runs.
test.describe("arriving at a section on a phone", () => {
  for (const id of ["faq", "range"]) {
    test(`/#${id} stops just under the header`, async ({ page }) => {
      test.skip(!narrow(page.viewportSize()?.width), "the choices are a phone's");
      await page.goto(`/#${id}`);
      const top = () =>
        page.evaluate((section) => Math.round(document.getElementById(section)?.getBoundingClientRect().top ?? 0), id);
      await expect.poll(top).toBe(60);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1_000);
      expect(await top()).toBe(60);
    });
  }
});

test.describe("WCAG on the home page", () => {
  // Looping footage needs a way to stop it (WCAG 2.2.2).
  test("the hero footage can be paused, and stays paused", async ({ page }) => {
    await page.goto("/");
    const video = page.locator("[data-hero-video]");
    await page.getByRole("button", { name: siteCopy.hero.pause }).click();
    await expect(page.getByRole("button", { name: siteCopy.hero.play })).toBeVisible();
    expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  });

  // A link in its sentence's colour must look like a link (WCAG 1.4.1).
  test("the FAQ’s WhatsApp link is underlined", async ({ page }) => {
    await page.goto("/");
    const link = page.locator('[data-section="faq"]').getByRole("link", { name: siteCopy.faq.intro.link });
    expect(await link.evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe("underline");
  });

  // The fixed header and the sticky bar never cover what the keyboard has reached (WCAG 2.4.11).
  test("a focused link is never under the header or the sticky bar", async ({ page }) => {
    await page.goto("/");
    await openFooterGroups(page);
    const height = page.viewportSize()?.height ?? 0;
    // The sticky bar is a phone's: a wider screen keeps no room for it at the foot.
    const bar = narrow(page.viewportSize()?.width) ? 64 : 0;
    for (const name of ["Try-on", "Privacy", "Terms"]) {
      const link = page.locator("footer").getByRole("link", { name, exact: true });
      await link.focus();
      // The page scrolls smoothly; where the link comes to rest is what counts.
      const clear = async () => {
        const box = await link.boundingBox();
        return box !== null && box.y >= 56 && box.y + box.height <= height - bar;
      };
      await expect.poll(clear, { message: name }).toBe(true);
    }
  });

  // The page keeps its width on a 320 px phone, the results' strip scrolling within it.
  test("the page fits a 320 px screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});

test.describe("other pages", () => {
  test("an unknown path gets the 404 page in the site layout", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: siteCopy.notFound.title })).toBeVisible();
    await expect(page.locator("header")).toBeVisible();
  });

  // Counsel's documents: a numbered heading per section, the Grievance Officer reached by a tap, and the terms' table.
  test("privacy and terms are counsel's documents, numbered, with the Grievance Officer a tap away", async ({
    page,
  }) => {
    const { privacy, terms } = siteCopy.legalPages;
    await page.goto("/privacy");
    await expect(page.locator("article h2")).toHaveCount(privacy.sections.length);
    await expect(page.getByRole("heading", { name: /grievance redressal officer/i })).toBeVisible();
    await expect(page.locator('article a[href="mailto:grievance@maneman.in"]').first()).toBeVisible();
    await expect(page.locator(".label", { hasText: siteCopy.placeholderTag })).toHaveCount(0);
    await page.goto("/terms");
    await expect(page.locator("article h2")).toHaveCount(terms.sections.length + 1);
    await expect(page.getByText("the courts of competent jurisdiction in New Delhi", { exact: false })).toBeVisible();
    await expect(page.locator('article a[href="tel:+919007973247"]')).toBeVisible();
    await expect(page.getByRole("cell", { name: "Up to 100%" })).toHaveCount(2);
    await expect(page.locator(".label", { hasText: siteCopy.placeholderTag })).toHaveCount(0);
  });

  // The footer gives the number on WhatsApp, and the line to call (ADR 0344).
  test("the footer gives the business number on WhatsApp, and the line to call", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: siteCopy.whatsapp.label })).toHaveAttribute(
      "href",
      "https://wa.me/919034572990",
    );
    await expect(page.locator('footer a[href^="tel:"]')).toHaveAttribute("href", "tel:+919034572990");
  });

  // A chat begun with the visitor's reference opens with the page's greeting (site/src/lib/contact-clicks.ts).
  test("every page carries the chat greeting a chat with the visitor's reference opens with", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("body")).toHaveAttribute("data-chat-greeting", siteCopy.whatsapp.greeting);
  });

  // A reminder or the launch alert could be stopped only from the app.
  test("/stop stops the messages its link names in one tap, and forgets the link", async ({ page }) => {
    const sent: unknown[] = [];
    await page.route("**/api/stop", (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { purpose: "whatsapp_launches" } });
    });
    await visit(page, "/stop#the-token");
    await page.getByRole("button", { name: siteCopy.stopMessages.ask.button }).click();

    await expect(page.getByRole("heading", { name: siteCopy.stopMessages.done.title })).toBeFocused();
    await expect(page.getByText(siteCopy.stopMessages.done.whatsapp_launches)).toBeVisible();
    expect(sent).toEqual([{ token: "the-token" }]);
    expect(new URL(page.url()).hash).toBe("");
  });

  // Its page said nothing while the answer was on its way, so a slow phone looked as though the tap was missed.
  test("/stop shows it is stopping them, and a second tap sends nothing", async ({ page }) => {
    let sent = 0;
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/api/stop", async (route) => {
      sent += 1;
      await held;
      await route.fulfill({ json: { purpose: "whatsapp_launches" } });
    });
    await visit(page, "/stop#the-token");
    const stop = page.getByRole("button", { name: siteCopy.stopMessages.ask.button });
    const before = await stop.boundingBox();
    await stop.click();
    await expect(stop).toHaveAttribute("aria-busy", "true");
    await expect(stop.locator("[class*='spinner']")).toBeVisible();
    expect(await stop.boundingBox()).toEqual(before);
    await stop.click({ force: true });
    answer();
    await expect(page.getByRole("heading", { name: siteCopy.stopMessages.done.title })).toBeFocused();
    expect(sent).toBe(1);
  });

  test("/stop says a refused or missing link no longer works, and how else to stop", async ({ page }) => {
    await page.route("**/api/stop", (route) =>
      route.fulfill({ status: 404, json: { error: { code: "not_found", request_id: "r" } } }),
    );
    await visit(page, "/stop#forged");
    await page.getByRole("button", { name: siteCopy.stopMessages.ask.button }).click();
    await expect(page.getByRole("heading", { name: siteCopy.stopMessages.expired.title })).toBeVisible();

    await visit(page, "/stop");
    await expect(page.getByRole("heading", { name: siteCopy.stopMessages.expired.title })).toBeVisible();
    await expect(page.getByRole("link", { name: siteCopy.whatsapp.display, exact: true })).toHaveAttribute(
      "href",
      "https://wa.me/919034572990",
    );
  });

  test("every page says it is mm-site, and is not indexed outside production", async ({ page }) => {
    for (const path of ["/", "/try", "/book", "/privacy", "/terms", "/stop"]) {
      await page.goto(path);
      await expect(page.locator('meta[name="mm-worker"]')).toHaveAttribute("content", "mm-site");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    }
  });
});
