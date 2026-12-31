// Refer in the app for the fitted client of e2e/app/fitted.ts, against the local mm-api. The
// client has no credits and nobody fitted yet, so this covers the invite, the card choice, the preview and the
// empty tracker; the grant itself is covered in the worker tests.
//
// The share sheet is the phone's, which no desktop browser here has: the tests that share stand one in before the
// app loads (stubShareSheet), taking files or not, as a phone's does.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { PORTS } from "../../scripts/lib/local-stack.ts";
import { expect, expectUsage, outsideContract, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fittedClient } from "./fitted.ts";
import { nextVisitClients } from "./next-visit.ts";
import { logIn, signIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { listMonth, yearInIndia } from "../../packages/web-kit/dates.ts";
import { lockupPlaces } from "../../apps/app/src/refer/card-layout.ts";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

/** What the stand-in share sheet was given: each file as its name, type and size, and the words. */
interface Shared {
  readonly files: readonly { readonly name: string; readonly type: string; readonly size: number }[];
  readonly text: string | undefined;
}

/**
 * A phone's share sheet, stood in before the app loads. With `files` it takes JPEGs (canShare); without, it has no
 * canShare at all, as a phone that shares words only. Each share is kept, unless a refusal is waiting (refuseNext).
 */
async function stubShareSheet(page: Page, files: boolean): Promise<void> {
  await page.addInitScript((takesFiles: boolean) => {
    const shared: Shared[] = [];
    const refusals: string[] = [];
    Object.assign(window, { shared, refusals });
    if (takesFiles) {
      Object.defineProperty(Navigator.prototype, "canShare", {
        configurable: true,
        value: (data?: ShareData) => (data?.files ?? []).every((file) => file.type === "image/jpeg"),
      });
    } else {
      Reflect.deleteProperty(Navigator.prototype, "canShare");
    }
    Object.defineProperty(Navigator.prototype, "share", {
      configurable: true,
      value: (data?: ShareData) => {
        const refusal = refusals.shift();
        if (refusal !== undefined) return Promise.reject(new DOMException("Not shared.", refusal));
        const kept = (data?.files ?? []).map((file) => ({ name: file.name, type: file.type, size: file.size }));
        shared.push({ files: kept, text: data?.text });
        return Promise.resolve();
      },
    });
  }, files);
}

/** Every share the stand-in sheet has taken. */
const sharedSoFar = (page: Page) => page.evaluate(() => (window as unknown as { shared: Shared[] }).shared);

/** The next share is refused with a DOMException of this name, as a phone refuses one or the client backs out. */
const refuseNext = (page: Page, name: "NotAllowedError" | "AbortError") =>
  page.evaluate((refusal) => {
    (window as unknown as { refusals: string[] }).refusals.push(refusal);
  }, name);

/** The house card as the app bundles it (scripts/build/make-house-card.ts). */
const HOUSE_CARD = readFileSync("apps/app/src/refer/invite-house.jpg");

/** The invite's own card sent as a photograph, with the invite's words as its caption. */
const cardWithInvite = (size: number) => ({
  files: [{ name: "mane-man-invite.jpg", type: "image/jpeg", size }],
  text: expect.stringMatching(/Mane Man, at home\. .*\/r\/[A-Z0-9]{8}$/) as unknown as string,
});

const scan = async (page: Page) => {
  expect(await axeViolations(page)).toEqual([]);
};

async function toRefer(page: Page) {
  await logIn(page, fittedClient().mobile);
  await page.getByRole("navigation").getByRole("link", { name: appCopy.refer.title }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.refer.title })).toBeVisible();
}

// Rewards' own Copy link sends the link alone, which never carries a card; where the phone will not copy, the sheet
// opens with its other ways.
test("Rewards copies the invite's link itself, and opens the sheet where the phone will not copy", async ({
  page,
  usage,
}) => {
  await toRefer(page);
  await page.getByRole("main").getByRole("button", { name: appCopy.refer.preview.copy }).click();
  await expect(page.getByRole("status").filter({ hasText: appCopy.refer.preview.copied })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/r\/[A-Z0-9]{8}$/);
  await expectUsage(usage, ["invite_shared"]);

  await page.reload();
  await page.evaluate(() => {
    navigator.clipboard.writeText = () =>
      Promise.reject(new DOMException("The page may not write to the clipboard.", "NotAllowedError"));
  });
  await page.getByRole("main").getByRole("button", { name: appCopy.refer.preview.copy }).click();
  await expect(page.getByRole("dialog", { name: appCopy.refer.card.title })).toBeVisible();
});

test("Refer: the invite, the house card, the preview, and the empty tracker", async ({ page }) => {
  await toRefer(page);
  await expect(page.getByText("When a friend is fitted, you both get 3 free service visits.")).toBeVisible();
  // "No other discount applies", which is no longer so.
  await expect(page.getByText(/discount/i)).toHaveCount(0);
  // Nobody fitted yet, so no heading over an empty list.
  await expect(page.getByRole("heading", { name: appCopy.refer.fittedTitle })).toHaveCount(0);
  // Only the page scrolls, inside the frame: words that are only read out never stretch the window past the phone.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);

  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.refer.card.title });
  await expect(sheet).toBeVisible();
  // A title of two lines stays whole: the bar grows with it.
  const title = await sheet.getByRole("heading", { name: appCopy.refer.card.title }).boundingBox();
  expect(title?.y ?? -1).toBeGreaterThanOrEqual(0);
  await scan(page);
  await sheet.getByRole("radio", { name: /The Mane Man example card/ }).click();
  await sheet.getByRole("button", { name: appCopy.refer.card.next }).click();

  // The preview: the chat's bubble, exactly as the friend will see it, with the house card itself in it.
  const preview = page.getByRole("dialog", { name: appCopy.refer.preview.title });
  await expect(preview.getByText("You have a Mane Man invite")).toBeVisible();
  await expect(preview.getByText(/Thought you’d like this: Mane Man, at home\. .*\/r\/[A-Z0-9]{8}/)).toBeVisible();
  await expect(preview.locator("img").first()).toHaveAttribute("src", /invite-house/);
  await expect(preview.getByRole("link", { name: appCopy.refer.preview.whatsapp })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/\?text=/,
  );
  await preview.getByRole("button", { name: appCopy.refer.preview.copy }).click();
  await expect(page.getByRole("status").filter({ hasText: appCopy.refer.preview.copied })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/\/r\/[A-Z0-9]{8}$/);
  await scan(page);

  // Rewards reads the invite again as the sheet closes, and stays as it is meanwhile: the keyboard is back where it was.
  const readAgain = page.waitForResponse("**/api/refer");
  await preview.getByRole("button", { name: appCopy.refer.close }).click();
  await readAgain;
  await expect(page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp })).toBeFocused();
  await page.getByRole("link", { name: appCopy.refer.tracker }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.refer.fitted.title })).toBeVisible();
  await expect(page.getByText(appCopy.refer.fitted.none)).toBeVisible();
  await scan(page);

  // The empty tracker is not a dead end.
  await page.getByRole("button", { name: appCopy.refer.share }).click();
  await expect(page.getByRole("dialog", { name: appCopy.refer.card.title })).toBeVisible();
});

// A way to share that fails, not one the client backs out of, says so and offers another try.
test("says when the link could not be shared, and tries again", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await toRefer(page);
  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  await page.getByRole("radio", { name: /The Mane Man example card/ }).click();
  await page.getByRole("button", { name: appCopy.refer.card.next }).click();
  await page.evaluate(() => {
    const writeText = navigator.clipboard.writeText.bind(navigator.clipboard);
    let refused = false;
    navigator.clipboard.writeText = (text: string) => {
      if (refused) return writeText(text);
      refused = true;
      return Promise.reject(new DOMException("The page may not write to the clipboard.", "NotAllowedError"));
    };
  });
  // The sheet's own Copy link, over the page's.
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: appCopy.refer.preview.copy }).click();
  await expect(sheet.getByRole("alert")).toContainText(appCopy.refer.preview.failed.line);
  // On the smallest phone too, the other try is in sight with the words, clear of the foot.
  await expect(sheet.getByRole("button", { name: appCopy.refer.preview.failed.retry })).toBeInViewport({ ratio: 1 });
  // And the two quieter ways stand side by side, each on one line, in the order Rewards has them.
  const [copy, other] = [appCopy.refer.preview.copy, appCopy.refer.preview.other];
  const ways = await Promise.all([copy, other].map((name) => sheet.getByRole("button", { name }).boundingBox()));
  expect([ways[1]?.y, ways[1]?.height]).toEqual([ways[0]?.y, 48]);
  expect(ways[1]?.x ?? 0).toBeGreaterThan(ways[0]?.x ?? Infinity);
  await sheet.getByRole("button", { name: appCopy.refer.preview.failed.retry }).click();
  await expect(page.getByRole("status").filter({ hasText: appCopy.refer.preview.copied })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

/** From Refer to the preview (F4) with the house example chosen. */
async function toTheExample(page: Page) {
  await toRefer(page);
  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  await page.getByRole("radio", { name: /The Mane Man example card/ }).click();
  await page.getByRole("button", { name: appCopy.refer.card.next }).click();
  return page.getByRole("dialog", { name: appCopy.refer.preview.title });
}

// Invites once reached WhatsApp with no image: the app sent only words and a link, and the chat's preview
// of the link is all a friend could see. Where the phone can, the card itself goes, captioned with the invite.
test("sends the house card itself, captioned with the invite, where the phone shares files", async ({ page }) => {
  await stubShareSheet(page, true);
  const preview = await toTheExample(page);

  await preview.getByRole("link", { name: appCopy.refer.preview.whatsapp }).click();
  await expect.poll(() => sharedSoFar(page)).toEqual([cardWithInvite(HOUSE_CARD.byteLength)]);
  // The share sheet took it: WhatsApp's link was not followed as well.
  expect(page.context().pages()).toHaveLength(1);

  await preview.getByRole("button", { name: appCopy.refer.preview.other }).click();
  await expect.poll(() => sharedSoFar(page)).toHaveLength(2);
  expect((await sharedSoFar(page))[1]).toEqual(cardWithInvite(HOUSE_CARD.byteLength));
  await expect(preview.getByRole("alert")).toHaveCount(0);
});

test("keeps WhatsApp’s link, with the words alone, where the phone shares no files", async ({ page }) => {
  await stubShareSheet(page, false);
  await page.context().route("https://wa.me/**", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  const preview = await toTheExample(page);

  const whatsapp = preview.getByRole("link", { name: appCopy.refer.preview.whatsapp });
  await expect(whatsapp).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
  // The link opens with no opener (rel="noopener"), so the context sees the new tab, not this page.
  const opening = page.context().waitForEvent("page");
  await whatsapp.click();
  const opened = await opening;
  await opened.waitForLoadState();
  expect(opened.url()).toMatch(/^https:\/\/wa\.me\/\?text=Thought%20you.*%2Fr%2F[A-Z0-9]{8}$/);

  await preview.getByRole("button", { name: appCopy.refer.preview.other }).click();
  await expect
    .poll(() => sharedSoFar(page))
    .toEqual([{ files: [], text: expect.stringMatching(/\/r\/[A-Z0-9]{8}$/) as unknown as string }]);
});

// A client who made their card earlier sees it, and sends it: the preview's own route answers only on the public
// host, so the app reads the card from its own (GET /api/refer/card). The shared client has none, so it is answered.
test("shows a client’s stored card in the preview, and sends that card", async ({ page }) => {
  const card = await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#1a2740" } })
    .jpeg()
    .toBuffer();
  // Only the browser resolves app.localhost, so the invite is fetched from the app's server by its address.
  await page.route(
    (url) => url.pathname === "/api/refer",
    async (route) => {
      const response = await route.fetch({
        url: `http://127.0.0.1:${String(PORTS.app)}/api/refer`,
        headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
      });
      const refer = (await response.json()) as Record<string, unknown>;
      const stored = { state: "personal", version: 7, consented: true };
      await route.fulfill({ response, json: { ...refer, code: "SHARED01", card: stored } });
    },
  );
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/refer/card",
    (route) => {
      asked.push(`${route.request().method()} ${new URL(route.request().url()).search}`);
      return route.fulfill({ body: card, contentType: "image/jpeg" });
    },
  );
  await stubShareSheet(page, true);

  await toRefer(page);
  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  const theirOwn = page.getByRole("radio", { name: /My before and after/ });
  await expect(theirOwn).toBeChecked();
  await expect(page.locator("dialog[data-unread]")).toHaveCount(0);
  // The two cards are native radio buttons, which the arrow keys move between.
  await theirOwn.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: /The Mane Man example card/ })).toBeChecked();
  await page.keyboard.press("ArrowUp");
  await expect(theirOwn).toBeChecked();
  await page.getByRole("button", { name: appCopy.refer.card.next }).click();

  const preview = page.getByRole("dialog", { name: appCopy.refer.preview.title });
  const image = preview.locator("img").first();
  // Drawn from the very file that is sent.
  await expect(image).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1200);
  await preview.getByRole("link", { name: appCopy.refer.preview.whatsapp }).click();
  await expect.poll(() => sharedSoFar(page)).toEqual([cardWithInvite(card.byteLength)]);
  expect([...new Set(asked)]).toEqual(["GET ?code=SHARED01&v=7"]);
});

// The preview's alert is for a share that failed, not one the client backed out of.
test("says when the phone refused the card’s share, and nothing when the client backed out", async ({ page }) => {
  await stubShareSheet(page, true);
  const preview = await toTheExample(page);
  const whatsapp = preview.getByRole("link", { name: appCopy.refer.preview.whatsapp });

  await refuseNext(page, "NotAllowedError");
  await whatsapp.click();
  const failed = preview.getByRole("alert");
  await expect(failed).toContainText(appCopy.refer.preview.failed.line);
  await preview.getByRole("button", { name: appCopy.refer.preview.failed.retry }).click();
  await expect(preview.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => sharedSoFar(page)).toEqual([cardWithInvite(HOUSE_CARD.byteLength)]);

  await refuseNext(page, "AbortError");
  await whatsapp.click();
  // The tap takes the refusal; by the second frame after it the sheet has drawn whatever it made of it.
  await expect.poll(() => page.evaluate(() => (window as unknown as { refusals: string[] }).refusals)).toEqual([]);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(preview.getByRole("alert")).toHaveCount(0);
  expect(await sharedSoFar(page)).toHaveLength(1);
});

// Their own card was offered with no first-fit photographs to make it
// of, and ended in an error. This client's first fit has an after photograph and no before (e2e/app/fitted.ts).
test("offers their own card only once the first fit’s photographs are in", async ({ page }) => {
  await toRefer(page);
  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.refer.card.title });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("radio")).toHaveCount(1);
  await expect(sheet.getByRole("radio", { name: /The Mane Man example card/ })).toBeChecked();
  await scan(page);
});

/** The first fit's front photographs, before and after, answered here at these links. */
async function firstFitPair(page: Page, before: string, after: string) {
  const front = (url: string) => ({ angle: "front", url, thumbnail_url: null, width: 600, height: 800 });
  await page.route("**/api/photos", (route) =>
    route.fulfill({
      json: {
        visits: [
          {
            visit_id: fittedClient().firstFit.id,
            date: fittedClient().firstFit.date,
            type: "first_fit",
            photos: { before: [front(before)], after: [front(after)] },
          },
        ],
        try_ons: [],
      },
    }),
  );
}

// The card's lockup is drawn by the card's own measure, so it is no larger here than on the card that is made, and stands
// where that one has it (apps/app/src/refer/card-layout.ts): over the photographs, and over the ink before they come.
for (const photographs of ["come", "waited for"] as const) {
  test(`draws the lockup on their own card where the made one has it, its photographs ${photographs}`, async ({
    page,
  }) => {
    if (photographs === "come") await firstFitPair(page, "/e2e/before.jpg", "/e2e/after.jpg");
    else await page.route("**/api/photos", () => new Promise<void>(() => undefined));
    await toRefer(page);
    await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
    await expect(page.getByRole("radio", { name: /My before and after/ })).toBeVisible();
    const lockup = page.locator('svg[viewBox="0 0 1200 630"]');
    // The card is drawn before its photographs' answer comes, so they are waited for.
    await expect(lockup.locator("..").locator("img")).toHaveCount(photographs === "come" ? 2 : 0);
    const drawn = await lockup.evaluate((svg) => {
      const card = svg.parentElement?.getBoundingClientRect() ?? new DOMRect();
      const share = 1200 / card.width;
      return [...svg.querySelectorAll("path")].map((path) => {
        const { left, top, width, height } = path.getBoundingClientRect();
        return [left - card.left, top - card.top, width, height].map((figure) => figure * share);
      });
    });
    const places = Object.values(lockupPlaces()).map(({ left, top, width, height }) => [left, top, width, height]);
    expect(drawn).toHaveLength(places.length);
    places.forEach((place, nth) => {
      place.forEach((figure, at) => {
        expect(Math.abs((drawn[nth]?.[at] ?? Infinity) - figure)).toBeLessThan(4);
      });
    });
  });
}

// "Without consent, the first option opens F3 instead of selecting." The consent goes first, then the API is asked
// for the card; here it cannot make one, and the example is sent instead.
test("asks for the consent before choosing their own card, and sends the example when the card cannot be made", async ({
  page,
}) => {
  await firstFitPair(page, "/e2e/before.jpg", "/e2e/after.jpg");
  // The card is held until both taps are in, so the second lands while the first is still at work.
  const building = Promise.withResolvers<undefined>();
  let builds = 0;
  await page.route("**/api/refer/card", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    builds += 1;
    await building.promise;
    return route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "e2e" } } });
  });
  let consents = 0;
  await changed(page, "/api/refer", (refer) => ({
    ...refer,
    card: { ...(refer.card as Record<string, unknown>), consented: consents > 0 },
  }));
  await page.route("**/api/consents/*", (route) => {
    consents += 1;
    return route.fulfill({
      json: { purpose: "photos_referral_cards", granted: true, since: new Date().toISOString() },
    });
  });
  await toRefer(page);
  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  await page.getByRole("radio", { name: /My before and after/ }).click();
  await expect(page.getByRole("heading", { name: appCopy.refer.consent.title })).toBeVisible();
  await expect(page.getByText(appCopy.profile.referralCards.line)).toBeVisible();

  const allow = page.getByRole("button", { name: appCopy.refer.consent.allow });
  await allow.click();
  // Forced, because the tap this guards against is one the client makes whether it is taken or not.
  await allow.click({ force: true });
  building.resolve(undefined);

  await expect(page.getByRole("heading", { name: appCopy.refer.preview.title })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText(appCopy.refer.cardFailed);
  expect({ consents, builds }).toEqual({ consents: 1, builds: 1 });
});

// The whole of their own card: the consent recorded, then the card made by the API and read back to send, once each
// however often Allow is tapped. The card is answered here, so the shared client is left with the house card.
test("makes their own card, records one consent and asks for one card, when Allow is tapped twice", async ({
  page,
}) => {
  const card = await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#1a2740" } })
    .jpeg()
    .toBuffer();
  await firstFitPair(page, "/e2e/before.jpg", "/e2e/after.jpg");
  const asked: string[] = [];
  // Held until both taps are in, so the second lands while the first is still at work.
  const building = Promise.withResolvers<undefined>();
  let isMade = false;
  await changed(page, "/api/refer", (refer) => ({
    ...refer,
    card: isMade
      ? { state: "personal", version: 2, consented: true }
      : { state: "house", version: 1, consented: consents > 0 },
  }));
  await page.route("**/api/refer/card*", async (route) => {
    const request = route.request();
    asked.push(`${request.method()} ${new URL(request.url()).search}`);
    if (request.method() === "POST") {
      await building.promise;
      isMade = true;
      return route.fulfill({ json: { version: 2 } });
    }
    return route.fulfill({ body: card, contentType: "image/jpeg" });
  });
  // The consent itself is answered here too, so the shared client is not left agreeing to anything.
  let consents = 0;
  const sent: unknown[] = [];
  await page.route("**/api/consents/*", (route) => {
    consents += 1;
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: { purpose: "photos_referral_cards", granted: true, since: new Date().toISOString() },
    });
  });
  await stubShareSheet(page, true);

  await toRefer(page);
  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  await page.getByRole("radio", { name: /My before and after/ }).click();
  const allow = page.getByRole("button", { name: appCopy.refer.consent.allow });
  const example = page.getByRole("button", { name: appCopy.refer.consent.instead });
  await expect(allow).toBeVisible();
  const stood = [await example.boundingBox(), await allow.boundingBox()];
  await allow.click();
  await allow.click({ force: true });
  // Its spinner stands in its words' place: neither answer moves, nor grows, beneath the finger.
  await expect(allow.locator("[class*=spinner]")).toBeVisible();
  expect([await example.boundingBox(), await allow.boundingBox()]).toEqual(stood);
  building.resolve(undefined);

  const preview = page.getByRole("dialog", { name: appCopy.refer.preview.title });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole("alert")).toHaveCount(0);
  await expect(preview.locator("img").first()).toHaveAttribute("src", /^blob:/);
  // Its address names whose card it is.
  const whose: unknown = expect.stringMatching(/^GET \?code=[A-Z0-9]{8}&v=2$/);
  expect({ consents, asked }).toEqual({ consents: 1, asked: ["POST ", whose] });
  // Kept as given on the share sheet (docs/decisions/0094-where-a-consent-was-given.md).
  expect(sent).toEqual([{ granted: true, source: "app_share_sheet" }]);

  // The card the API made is the one sent, as it read back: the page may not fetch its own blob: link.
  await preview.getByRole("link", { name: appCopy.refer.preview.whatsapp }).click();
  await expect.poll(() => sharedSoFar(page)).toEqual([cardWithInvite(card.byteLength)]);
});

// Its words are the longest of the pair, and had sent the two one under the other as it waited.
for (const width of [390, 320]) {
  test(`the example, asked for in place of a yes that failed, waits with neither answer moving, at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await firstFitPair(page, "/e2e/before.jpg", "/e2e/after.jpg");
    await page.route("**/api/consents/*", (route) => route.abort());
    await page.route("**/api/refer/card", () => new Promise<void>(() => undefined));
    await toRefer(page);
    await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
    await page.getByRole("radio", { name: /My before and after/ }).click();
    const allow = page.getByRole("button", { name: appCopy.refer.consent.allow });
    const example = page.getByRole("button", { name: appCopy.refer.consent.instead });
    await allow.click();
    await expect(page.getByRole("alert")).toContainText(appCopy.booking.notChecked);
    const standing = async () => {
      const [no, yes] = [await example.boundingBox(), await allow.boundingBox()];
      return { no, yes, apart: (yes?.y ?? 0) - (no?.y ?? 0) };
    };
    const stood = await standing();
    await example.click();
    await expect(example.locator("[class*=spinner]")).toBeVisible();
    const waits = await standing();
    // The line that failed goes as it waits, and the sheet with it: the two stay as they were beside one another.
    expect([waits.apart, waits.no?.x, waits.no?.width, waits.no?.height, waits.yes?.x, waits.yes?.width]).toEqual([
      stood.apart,
      stood.no?.x,
      stood.no?.width,
      stood.no?.height,
      stood.yes?.x,
      stood.yes?.width,
    ]);
  });
}

// The sheet is drawn inside the page that opens it, whose own rules for a refusal never reach it.
for (const from of ["Rewards", "who has been fitted"] as const) {
  test(`a refused consent stands clear of its line, the sheet opened from ${from}`, async ({ page }) => {
    await firstFitPair(page, "/e2e/before.jpg", "/e2e/after.jpg");
    outsideContract("PATCH /api/consents/photos_referral_cards 429");
    await page.route("**/api/consents/*", (route) =>
      route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "e2e" } } }),
    );
    await toRefer(page);
    if (from === "Rewards") {
      await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
    } else {
      await page.getByRole("link", { name: appCopy.refer.tracker }).click();
      // Nor does the sheet's rule reach the page: its two lines keep the 4 px between them.
      const none = page.getByText(appCopy.refer.fitted.none);
      const lines = await none.evaluate((line) => {
        const next = line.nextElementSibling?.getBoundingClientRect().top ?? 0;
        return next - line.getBoundingClientRect().bottom;
      });
      expect(lines).toBe(4);
      await page.getByRole("button", { name: appCopy.refer.share, exact: true }).click();
    }
    await page.getByRole("radio", { name: /My before and after/ }).click();
    await page.getByRole("button", { name: appCopy.refer.consent.allow }).click();
    const sheet = page.getByRole("dialog", { name: appCopy.refer.consent.title });
    const refusal = await sheet.getByRole("alert").locator("../..").boundingBox();
    const line = await sheet.locator("p").first().boundingBox();
    expect((refusal?.y ?? 0) - ((line?.y ?? 0) + (line?.height ?? 0))).toBe(12);
  });
}

/**
 * One of the local mm-api's answers on the app's host, with `change` made to it. Only the browser resolves
 * app.localhost, so the answer is fetched from the app's server by its address, on the app's own host.
 */
async function changed(page: Page, path: string, change: (answer: Record<string, unknown>) => unknown) {
  await page.route(`**${path}`, async (route) => {
    const answer = await route.fetch({
      url: `http://127.0.0.1:${String(PORTS.app)}${path}`,
      headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
    });
    if (!answer.ok()) return route.fulfill({ response: answer });
    await route.fulfill({ response: answer, json: change((await answer.json()) as Record<string, unknown>) });
  });
}

// Ops set each side's visits apart
// (docs/decisions/0107-referral-rewards-in-the-console.md).
test("says what ops set each side gets, and beside each friend what the client earned", async ({ page }) => {
  await changed(page, "/api/me", (me) => ({
    ...me,
    referral_reward: { referrer_visits: 2, friend_visits: 4, valid_days: 180 },
  }));
  await changed(page, "/api/refer", (refer) => ({
    ...refer,
    fitted: [
      { first_name: "Karan", month: "2026-09", visits: 2 },
      { first_name: "Vikram", month: "2026-08", visits: 0 },
    ],
  }));
  await toRefer(page);
  await expect(
    page.getByText("When a friend is fitted, you get 2 free service visits, and your friend gets 4."),
  ).toBeVisible();
  // Beside each friend fitted, what it earned; nothing beside one that earned none.
  const fitted = page.getByRole("region", { name: appCopy.refer.fittedTitle }).getByRole("listitem");
  await expect(fitted.filter({ hasText: "Karan" })).toContainText(appCopy.refer.plusVisits(2));
  await expect(fitted.filter({ hasText: "Vikram" })).not.toContainText(appCopy.refer.plusVisits(0));

  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.refer.card.title });
  await sheet.getByRole("radio", { name: /The Mane Man example card/ }).click();
  await sheet.getByRole("button", { name: appCopy.refer.card.next }).click();
  const preview = page.getByRole("dialog", { name: appCopy.refer.preview.title });
  await expect(
    preview.getByText("Home-fitted hair patches across Delhi NCR. 4 service visits free when you’re fitted."),
  ).toBeVisible();
  // The message says it too, since a card sent as a photograph comes without the link's preview.
  const message =
    /^Thought you’d like this: Mane Man, at home\. 4 service visits free when you’re fitted\. \S+\/r\/[A-Z0-9]{8}$/;
  await expect(preview.getByText(message)).toBeVisible();
  const whatsapp = await preview.getByRole("link", { name: appCopy.refer.preview.whatsapp }).getAttribute("href");
  expect(new URL(whatsapp ?? "").searchParams.get("text")).toMatch(message);
  await preview.getByRole("button", { name: appCopy.refer.close }).click();

  await page.getByRole("link", { name: appCopy.refer.tracker }).click();
  const friends = page.getByRole("listitem");
  await expect(friends.filter({ hasText: "Karan" })).toContainText("2 visits earned");
  await expect(friends.filter({ hasText: "Vikram" })).not.toContainText("earned");
  await expect(page.getByText(appCopy.refer.fitted.earned, { exact: true })).toBeVisible();
});

test("switches off a client's photo card at once, and says what their link shows now", async ({ page }) => {
  let isDown = false;
  await changed(page, "/api/refer", (refer) => ({
    ...refer,
    // As the API answers this client, who has none; or theirs, until it is down.
    card: isDown ? refer.card : { state: "personal", version: 7, consented: true },
  }));
  outsideContract("DELETE /api/refer/card 429");
  let refuses = true;
  await page.route("**/api/refer/card", (route) => {
    if (refuses) return route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "e2e" } } });
    isDown = true;
    return route.fulfill({ status: 204 });
  });
  await toRefer(page);
  await page.getByRole("link", { name: appCopy.refer.tracker }).click();
  const off = page.getByRole("button", { name: appCopy.refer.revoke.open });
  await scan(page);
  const stood = await off.boundingBox();
  await off.click();
  // A refusal stands where the button stood, as far from what is over it as any block here.
  const refusal = page.getByRole("alert").filter({ hasText: appCopy.refer.revoke.failed }).locator("../..");
  expect((await refusal.boundingBox())?.y).toBe(stood?.y);
  refuses = false;
  await off.click();
  await expect(page.getByText(appCopy.refer.revoke.done)).toBeVisible();
  // The invite read again, not the wait for it, which has no button either.
  await expect(page.getByText(appCopy.refer.fitted.none)).toBeVisible();
  await expect(off).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

// Visits granted today last a year: their day alone read as today.
test("names the year of the day the free visits must be used by, where it is not this year", async ({ page }) => {
  const year = new Date().getFullYear() + 2;
  await changed(page, "/api/refer", (refer) => ({
    ...refer,
    credits: {
      ...(refer.credits as Record<string, unknown>),
      visits: 3,
      earliest_expiry: `${String(year)}-01-15T18:29:59.000Z`,
    },
  }));
  await toRefer(page);
  const left = page.getByText(appCopy.refer.leftUseBy(`15 Jan ${String(year)}`));
  await expect(left).toBeVisible();
  // Its word takes two lines and the next one's takes one: the two figures stand on one line all the same, and a word as
  // wide as its column stops clear of the next.
  const figures = await left.evaluate((word) =>
    [...(word.closest("dl")?.querySelectorAll("dd") ?? [])].map((figure) => {
      const { top, left: start, right: end } = figure.getBoundingClientRect();
      return { top, start, end };
    }),
  );
  expect(figures).toHaveLength(2);
  const [first, second] = figures;
  expect(second?.top).toBe(first?.top);
  expect((second?.start ?? 0) - (first?.end ?? 0)).toBeGreaterThanOrEqual(12);
});

// The Home the service worker kept from before mm-api answered the reward, and an mm-api rolled back, carry none,
// nor each friend's visits (apps/app/src/refer/reward.ts): Refer still draws, and gives no count.
test("draws Refer, its preview and its tracker, with no count, where the answers carry no reward", async ({ page }) => {
  outsideContract("GET /api/me 200", "GET /api/refer 200");
  await changed(page, "/api/me", ({ referral_reward: _gone, ...me }) => me);
  await changed(page, "/api/refer", (refer) => ({ ...refer, fitted: [{ first_name: "Karan", month: "2026-09" }] }));
  await toRefer(page);
  await expect(page.getByText("When a friend is fitted, we tell you.")).toBeVisible();

  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.refer.card.title });
  await sheet.getByRole("radio", { name: /The Mane Man example card/ }).click();
  await sheet.getByRole("button", { name: appCopy.refer.card.next }).click();
  const preview = page.getByRole("dialog", { name: appCopy.refer.preview.title });
  await expect(preview.getByText("Home-fitted hair patches across Delhi NCR.", { exact: true })).toBeVisible();
  await expect(preview.getByText(/^Thought you’d like this: Mane Man, at home\. \S+\/r\/[A-Z0-9]{8}$/)).toBeVisible();
  await preview.getByRole("button", { name: appCopy.refer.close }).click();

  await page.getByRole("link", { name: appCopy.refer.tracker }).click();
  const karan = page.getByRole("listitem").filter({ hasText: "Karan" });
  await expect(karan).toContainText(appCopy.refer.fitted.when(listMonth("2026-09", yearInIndia(Date.now()))));
  await expect(karan).not.toContainText("earned");
  await expect(page.getByText("NaN")).toHaveCount(0);
});

test("draws a lead’s empty Refer, with no count, where the Home carries no reward", async ({ page }) => {
  outsideContract("GET /api/me 200");
  await changed(page, "/api/me", ({ referral_reward: _gone, ...me }) => me);
  await signIn(page);
  await page.getByRole("navigation").getByRole("link", { name: appCopy.refer.title }).click();
  await expect(page.getByText(appCopy.empty.refer.lines(null, null)[0])).toBeVisible();
  await expect(page.getByText("Then, when a friend is fitted, we tell you.")).toBeVisible();
});

// Before their first consultation a client has nothing to vouch for, so Refer is reachable but empty. It once
// told them that nobody they referred had been fitted.
test("a client with no consultation done sees Refer’s empty state, with no invite to send", async ({ page }) => {
  await signIn(page);
  await page.getByRole("navigation").getByRole("link", { name: appCopy.refer.title }).click();
  await expect(page.getByText(appCopy.empty.refer.lines(null, null)[0])).toBeVisible();
  await expect(page.getByText("Then, when a friend is fitted, you both get 3 free service visits.")).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp })).toHaveCount(0);
  await scan(page);
});

// An invited friend was never reminded in the app of the visits the invite
// promised them.
test("a client not yet fitted who came with an invite is told what it gives them at their fit", async ({ page }) => {
  await changed(page, "/api/me", (me) => ({ ...me, pending_invite: { referrer_first_name: "Rohit" } }));
  await signIn(page);
  await page.getByRole("navigation").getByRole("link", { name: appCopy.refer.title }).click();
  await expect(page.getByText("Rohit’s invite: your 3 free service visits arrive when you’re fitted.")).toBeVisible();
  await expect(page.getByText("Invite friends after your first demo.")).toBeVisible();
});

// Refer waited for a first fit; it opens at the first consultation, with the example card until the fit's photos.
test("opens at a first consultation done, offering the example card until the first fit's photographs", async ({
  page,
}) => {
  const { firstFit } = nextVisitClients();
  await logIn(page, firstFit.mobile);
  await page.getByRole("navigation").getByRole("link", { name: appCopy.refer.title }).click();
  await page.getByRole("button", { name: appCopy.refer.inviteOnWhatsApp }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.refer.card.title });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("radio", { name: /My before and after/ })).toHaveCount(0);
  await expect(sheet.getByRole("radio", { name: /The Mane Man example card/ })).toBeVisible();
});
