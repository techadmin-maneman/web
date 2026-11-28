// The site's Worker writes the invite's words into the landing (site/src/worker.ts, site/src/lib/invite-words.ts), so
// the first paint is already the invite's, and the island wakes saying the same. The e2e server has no Worker, so the
// page is written here as the Worker writes it.

import { HOUSE_CARD, HOUSE_CARD_PAGE } from "../src/config/house-card.ts";
import type { Page } from "@playwright/test";
import { expect, fakeTurnstile, test } from "./support.ts";
import { arrivalWords } from "../site/src/lib/invite-words.ts";
import { referral } from "../site/src/content/referral.ts";

const CODE = "RM4K7P";
const INVITE = {
  state: "valid" as const,
  referrer_first_name: "Rohit",
  partner: null,
  friend_visits: null,
  discount: null,
  card: { state: "personal" as const, version: 2 },
};
const REWARD = { referrer_visits: 3, friend_visits: 3, valid_days: 365 };
const WORDS = arrivalWords(INVITE, REWARD, CODE);
const WORDS_HOUSE = referral.arrival.card.house;

const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/** Serves the landing as the Worker would, and holds the island's script until `wake`. */
async function writtenLanding(page: Page): Promise<() => void> {
  await fakeTurnstile(page);
  await page.route(`**/r/${CODE}`, async (route) => {
    const built = await route.fetch();
    const html = (await built.text())
      .replace("<body", `<body data-reward="${attribute(JSON.stringify(REWARD))}"`)
      .replace('data-invite=""', `data-invite="${attribute(JSON.stringify({ ...INVITE, code: CODE }))}"`)
      .replace(/(data-invite-from[^>]*>)[^<]*/, `$1${String(WORDS.from)}`)
      .replace(/<img[^>]*data-invite-card[^>]*>/, (tag) =>
        tag
          .replace(/ src="[^"]*"/, ` src="${attribute(WORDS.card.src)}"`)
          .replace(/ alt="[^"]*"/, ` alt="${attribute(WORDS.card.alt)}"`),
      )
      .replace(/(data-invite-offer[^>]*>)/, `$1<p>${String(WORDS.offer)}</p>`);
    await route.fulfill({ response: built, body: html });
  });
  // Nothing the island asks for may be needed: the page holds the invite and the reward.
  await page.route("**/api/r/*", (route) => route.abort());
  await page.route("**/api/referral-reward", (route) => route.abort());
  await page.route("**/api/og/*", (route) => route.fulfill({ status: 302, headers: { location: HOUSE_CARD } }));
  let wake: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    wake = resolve;
  });
  await page.route("**/_astro/Landing.*.js", async (route) => {
    await held;
    await route.continue();
  });
  return wake;
}

// Until the island woke, the page said "You have an invite" beside the house card.
test("paints the invite's words before the island wakes, and keeps them as it wakes", async ({ page }) => {
  const wake = await writtenLanding(page);
  await page.goto(`/r/${CODE}`);
  const from = page.locator("[data-invite-from]");
  const card = page.locator("[data-invite-card]");
  const offer = page.locator("[data-invite-offer] p");
  const said = async () => ({
    from: await from.textContent(),
    card: await card.getAttribute("src"),
    alt: await card.getAttribute("alt"),
    offer: await offer.allTextContents(),
  });
  const written = { from: WORDS.from, card: WORDS.card.src, alt: WORDS.card.alt, offer: [WORDS.offer] };
  expect(await said()).toEqual(written);

  // Any change to the words as it wakes, however brief, is a flash of other words.
  await page.evaluate(() => {
    const changes: string[] = [];
    (window as Window & { changes?: string[] }).changes = changes;
    const watched = document.querySelectorAll("[data-invite-from], [data-invite-card], [data-invite-offer]");
    const observer = new MutationObserver((records) => {
      for (const record of records) changes.push(record.type);
    });
    for (const each of watched) {
      observer.observe(each, { childList: true, subtree: true, characterData: true, attributeFilter: ["src", "alt"] });
    }
  });
  wake();
  await page.waitForFunction(() => document.querySelectorAll("astro-island[ssr]").length === 0);
  expect(await said()).toEqual(written);
  expect(await page.evaluate(() => (window as Window & { changes?: string[] }).changes)).toEqual([]);
});

// The referrer's card failed before the island woke, so its fallback never ran, and the page kept a broken image.
test("puts the house card in for a referrer's card that failed before the island woke", async ({ page }) => {
  const wake = await writtenLanding(page);
  await page.route("**/api/og/*", (route) => route.abort());
  await page.goto(`/r/${CODE}`);
  await page.waitForFunction(() => document.querySelector<HTMLImageElement>("[data-invite-card]")?.complete === true);
  wake();
  await page.waitForFunction(() => document.querySelectorAll("astro-island[ssr]").length === 0);
  await expect(page.locator("[data-invite-card]")).toHaveAttribute("src", HOUSE_CARD_PAGE);
  await expect(page.locator("[data-invite-card]")).toHaveAttribute("alt", WORDS_HOUSE);
});
