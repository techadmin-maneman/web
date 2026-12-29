// Gurgaon's page and its films (docs/decisions/0326-one-page-per-city.md): its own clients' footage in the hero, and
// films that fetch nothing until they are tapped, then play in their poster's place and take focus. The home page
// keeps its own hero and has no founder's film. The hero books, one field at a time, and /book goes on from it
// (docs/decisions/0364-the-form-in-the-city-hero.md).
import type { Locator, Page } from "@playwright/test";
import { expect, NUMBER_CODE, NUMBER_CODE_ID, test } from "./support.ts";
import { booking, founderFilm, founderNote, gurgaonFilms, hero, numberCode, tryOn } from "../site/src/content/site.ts";
import { referral } from "../site/src/content/referral.ts";
import { LANDING_LINE } from "../src/config/notices.ts";
import {
  AGREE_TERMS,
  bookServed,
  checkPincode,
  continueAndBook,
  COUNTED,
  keepAndProve,
  leadCalls,
  mockApi,
  pincodesTold,
  SERVED,
  servedCalls,
  UNSERVED,
} from "./book-fixtures.ts";

test("leads with its own clients' footage, and fetches a film only once it is tapped", async ({ page }) => {
  const fetched: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(".mp4")) fetched.push(request.url());
  });
  await page.goto("/areas/gurgaon");
  await expect(page.locator("[data-hero-video]")).toHaveAttribute("data-phone-film", /gurgaon-hero-phone/);
  const story = gurgaonFilms.films[1];
  if (story === undefined) throw new Error("the Gurgaon page has a second film");
  const play = page.getByRole("button", { name: story.play, exact: true });
  await play.scrollIntoViewIfNeeded();
  expect(fetched.filter((url) => url.includes("gurgaon-story-nitin"))).toEqual([]);

  await play.click();
  const film = page.locator(`video[aria-label="${story.name}"]`);
  await expect(film).toBeFocused();
  await expect(film).toHaveAttribute("controls", "");
  await expect(play).toHaveCount(0);
  await expect.poll(() => fetched.some((url) => url.includes("gurgaon-story-nitin"))).toBe(true);
  await expect.poll(() => film.evaluate((video: HTMLVideoElement) => !video.paused)).toBe(true);

  // One voice at a time: starting the founder's film, from the keyboard, pauses Nitin's. The film takes focus, and
  // nothing around it clips the ring that shows it.
  await page.getByRole("button", { name: founderFilm.play, exact: true }).focus();
  await page.keyboard.press("Enter");
  const founder = page.locator(`video[aria-label="${founderFilm.name}"]`);
  await expect(founder).toBeFocused();
  expect(await founder.evaluate((video) => getComputedStyle(video.parentElement ?? video).overflow)).toBe("visible");
  expect(await film.evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
});

// Under a finger a button answers past its own edge; Play's reach is the poster over it, not the button's box.
test.describe("under a finger", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("plays a film from a tap on its poster", async ({ page }) => {
    await page.goto("/areas/gurgaon");
    const story = gurgaonFilms.films[1];
    if (story === undefined) throw new Error("the Gurgaon page has a second film");
    const play = page.getByRole("button", { name: story.play, exact: true });
    await play.scrollIntoViewIfNeeded();
    const button = await play.boundingBox();
    if (button === null) throw new Error("Play is not on screen");
    await page.touchscreen.tap(button.x + button.width / 2, button.y - 120);
    await expect(page.locator(`video[aria-label="${story.name}"]`)).toBeFocused();
    await expect(play).toHaveCount(0);
  });
});

test("plays a film from a click on its poster", async ({ page }) => {
  await page.goto("/areas/gurgaon");
  const story = gurgaonFilms.films[1];
  if (story === undefined) throw new Error("the Gurgaon page has a second film");
  const play = page.getByRole("button", { name: story.play, exact: true });
  await play.scrollIntoViewIfNeeded();
  const button = await play.boundingBox();
  if (button === null) throw new Error("Play is not on screen");
  await page.mouse.click(button.x + button.width / 2, button.y - 120);
  await expect(page.locator(`video[aria-label="${story.name}"]`)).toBeFocused();
  await expect(play).toHaveCount(0);
});

// The wide cut stands its people at the right, its heads at its top, so a screen narrower than the film crops about
// them and a wider one only its foot (ADRs 0353, 0360); a screen that crosses a phone's width takes the other cut,
// framed as itself, whichever way it turns.
test("plays each screen its own cut as the screen turns", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/areas/gurgaon");
  const hero = page.locator("[data-hero-video]");
  await expect(hero).toHaveAttribute("data-cut", "wide");
  const framing = (selector: string) =>
    page.locator(selector).evaluate((element) => getComputedStyle(element).objectPosition);
  expect(await framing("[data-hero-video]")).toBe("0% 0%");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(hero).toHaveAttribute("data-cut", "phone");
  await expect(hero).toHaveAttribute("src", /gurgaon-hero-phone/);
  expect(await framing("[data-hero-video]")).toBe("50% 50%");
  expect(await framing("[data-section=hero] .poster")).toBe("50% 50%");

  await page.setViewportSize({ width: 1440, height: 780 });
  await expect(hero).toHaveAttribute("data-cut", "wide");
  await expect(hero).not.toHaveAttribute("src", /gurgaon-hero-phone/);
  expect(await framing("[data-hero-video]")).toBe("0% 0%");
});

// On a laptop the guarantee and the note run down the left, and the film stands beside both at the column's right edge;
// the note keeps its place as it unfolds.
test("stands the founder's film beside the guarantee and the note, which unfolds in place", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/areas/gurgaon");
  const band = page.locator('[data-section="guarantee"]');
  const guarantee = band.locator(".guarantee-part");
  const note = band.locator('[data-section="founder"]');
  const film = band.locator(".founder-film");
  await film.scrollIntoViewIfNeeded();
  const top = async (part: typeof film) => Math.round((await part.boundingBox())?.y ?? -1);

  expect(await top(film)).toBe(await top(guarantee));
  expect(Math.round((await note.boundingBox())?.x ?? -1)).toBe(Math.round((await guarantee.boundingBox())?.x ?? 0));
  const column = await band.locator(".container").evaluate((container) => {
    return container.getBoundingClientRect().right - parseFloat(getComputedStyle(container).paddingRight);
  });
  const filmBox = await film.boundingBox();
  expect(Math.round((filmBox?.x ?? 0) + (filmBox?.width ?? 0))).toBe(Math.round(column));

  const noteTop = await top(note);
  const filmTop = await top(film);
  await note.locator("summary", { hasText: founderNote.more }).click();
  await expect(note.locator("details")).toHaveAttribute("open", "");
  expect(await top(note)).toBe(noteTop);
  expect(await top(film)).toBe(filmTop);
});

test("leaves the home page its own hero, with no founder's film", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("[data-hero-video]")).toHaveAttribute("data-phone-film", /fit-film-phone/);
  // Its film stands in the middle of its frame.
  await expect(page.locator("[data-section=hero] .footage")).not.toHaveAttribute("data-subject");
  await expect(page.getByRole("button", { name: founderFilm.play, exact: true })).toHaveCount(0);
});

/** Where an element's top is on the page, to the pixel. */
const top = async (element: Locator) => Math.round((await element.boundingBox())?.y ?? -1);

/** An element's height and width, to the pixel. */
const size = async (element: Locator) => {
  const box = await element.boundingBox();
  return { height: Math.round(box?.height ?? -1), width: Math.round(box?.width ?? -1) };
};

/** The hero's events for the analytics tags, kept in the tab, so the ones sent just before it leaves can be read. */
async function keepAnalytics(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const kept: unknown[] = JSON.parse(sessionStorage.getItem("e2e-analytics") ?? "[]") as unknown[];
    const layer: unknown[] = ((window as unknown as { dataLayer?: unknown[] }).dataLayer ??= []);
    const push = layer.push.bind(layer);
    layer.push = (...entries: unknown[]) => {
      kept.push(...entries.map((entry) => Array.from(entry as ArrayLike<unknown>)));
      sessionStorage.setItem("e2e-analytics", JSON.stringify(kept));
      return push(...entries);
    };
  });
}

const keptLeads = async (page: Page) => {
  const kept = await page.evaluate(() => sessionStorage.getItem("e2e-analytics") ?? "[]");
  return (JSON.parse(kept) as unknown[][]).filter(([command, name]) => command === "event" && name === "generate_lead");
};

/** Gurgaon's page, once the hero's form has woken: the page's other islands wake only as they are scrolled to. */
async function openGurgaon(page: Page): Promise<void> {
  await page.goto("/areas/gurgaon");
  await page.locator("[data-section=hero] astro-island:not([ssr])").waitFor({ state: "attached" });
}

/** The hero, with the field each step shows and the step's button. */
function heroForm(page: Page) {
  const part = page.locator("[data-section=hero]");
  return {
    part,
    title: part.locator("h1"),
    name: part.getByLabel(referral.form.name),
    mobile: part.getByLabel(referral.form.mobile),
    code: part.getByLabel(numberCode.label),
    pincode: part.getByLabel(referral.pincode.title),
    button: (name: string) => part.getByRole("button", { name, exact: true }),
    press: (name: string) => part.getByRole("button", { name, exact: true }).click(),
  };
}

/** Through the hero's steps to the answer for a pincode: the name, the number, its code, then the pincode checked. */
async function heroToAnswer(page: Page, pincode: string) {
  const form = heroForm(page);
  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await form.mobile.fill("9810000000");
  await form.press(booking.next);
  await form.code.fill(NUMBER_CODE);
  await form.press(booking.confirmNumber);
  await form.pincode.fill(pincode);
  await form.press(referral.pincode.check);
  return form;
}

// The space the two buttons had books: each field takes the one before's place, an error shows beneath it, and the
// form holds its tallest step's height, so neither moves the field or the words above it.
test("books in the hero one field at a time, moving nothing, and /book goes on at the visit", async ({ page }) => {
  const sent = await mockApi(page);
  const leads = await leadCalls(page);
  const served = await servedCalls(page, [COUNTED]);
  const told = await pincodesTold(page);
  await keepAnalytics(page);
  await openGurgaon(page);
  const form = heroForm(page);
  await expect(form.part.getByText(hero.book, { exact: true })).toBeVisible();
  // Each field shares its row's top with the button beside it.
  const rowAt = await top(form.button(booking.next));
  const titleAt = await top(form.title);
  const fieldWidth = (await size(form.name)).width;
  // The line beneath the name and the number, and the button beside them, stay as the form moves on to the number.
  const line = form.part.locator("p", { hasText: LANDING_LINE.before });
  const lineAt = await top(line);
  const buttonSize = await size(form.button(booking.next));
  const stays = async (button: string) => {
    expect(await top(form.button(button))).toBe(rowAt);
    expect(await top(form.title)).toBe(titleAt);
  };

  await form.press(booking.next);
  await expect(form.part.getByText(referral.form.nameError)).toBeVisible();
  await expect(form.name).toBeFocused();
  await stays(booking.next);
  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await expect(form.mobile).toBeFocused();
  await stays(booking.next);
  expect(await top(line)).toBe(lineAt);
  expect(await size(form.button(booking.next))).toEqual(buttonSize);
  expect((await size(form.mobile.locator("xpath=.."))).height).toBe(buttonSize.height);

  await form.mobile.fill("98100");
  await form.press(booking.next);
  await expect(form.part.getByText(referral.form.mobileError)).toBeVisible();
  await stays(booking.next);
  expect(leads).toHaveLength(0);

  // Continue keeps the lead under the hero's one line, which shows no line on our ads.
  await form.mobile.fill("9810000000");
  await form.press(booking.next);
  await expect(form.code).toBeFocused();
  await stays(booking.confirmNumber);
  // The code's boxes stand as tall as its button, and as wide as the name's field, as on /book.
  expect(await size(form.code)).toEqual({ ...(await size(form.button(booking.confirmNumber))), width: fieldWidth });
  expect(leads.map((call) => call.postDataJSON() as Record<string, unknown>)).toEqual([
    expect.objectContaining({ name: "Test Visitor", mobile: "9810000000", notice: "landing-line-v1" }),
  ]);
  expect(leads[0]?.postDataJSON()).not.toHaveProperty("ad_notice");

  const wrong = { verified: false, attempts_left: 2 };
  await page.route("**/api/number-code/verify", (route) => route.fulfill({ json: wrong }), { times: 1 });
  await form.code.fill("000000");
  await form.press(booking.confirmNumber);
  await expect(form.part.getByText(numberCode.wrong(2))).toBeVisible();
  await stays(booking.confirmNumber);

  await form.code.fill(NUMBER_CODE);
  await form.press(booking.confirmNumber);
  await expect(form.pincode).toBeFocused();
  await stays(referral.pincode.check);
  expect((await size(form.pincode)).width).toBe(fieldWidth);
  // A white box on the navy: a navy edge, as one typed in on white has, would be lost.
  await expect(form.pincode).toHaveCSS("outline-color", "rgb(185, 139, 69)");
  await form.pincode.fill(SERVED.pincode);
  await form.press(referral.pincode.check);
  await expect(form.part.getByText(`We come to ${SERVED.area}`)).toBeVisible();
  expect(await top(form.title)).toBe(titleAt);
  // The pincode is kept with the lead, as on /book (ADR 0391).
  expect(told).toEqual([{ mobile: "9810000000", number_code_id: NUMBER_CODE_ID, pincode: SERVED.pincode }]);

  // Book tells the ads of the lead, as the city page's hero's, then /book goes on at the visit, the person kept.
  await form.press(booking.start);
  await expect(page).toHaveURL(/\/book$/);
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();
  expect(served).toHaveLength(1);
  expect(await keptLeads(page)).toEqual([
    ["event", "generate_lead", expect.objectContaining({ page: "city", form_location: "hero" })],
    ["event", "generate_lead", expect.objectContaining({ page: "city", form_location: "hero" })],
  ]);

  // Back from the visit, /book's first step holds the number proved and the pincode served.
  await page.goBack();
  await expect(page.getByRole("button", { name: booking.start })).toBeVisible();
  await page.goForward();
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();
  await continueAndBook(page);
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]?.postDataJSON()).toMatchObject({ name: "Test Visitor", notice: "landing-line-v1" });
});

// /book's own boxes are what a number changed there was agreed under, the terms' ticked by the visitor themselves, and
// its booking records them too.
test("a number changed on /book after the hero is booked under /book's agreement", async ({ page }) => {
  const sent = await mockApi(page);
  const leads = await leadCalls(page);
  await openGurgaon(page);
  const form = await heroToAnswer(page, SERVED.pincode);
  await form.press(booking.start);
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();

  await page.goBack();
  await page.getByRole("button", { name: booking.changeYouLabel }).click();
  const terms = page.getByRole("checkbox", { name: AGREE_TERMS });
  await expect(terms).toBeChecked();
  await page.getByLabel(tryOn.gate.mobile).fill("9810000001");
  await expect(terms).not.toBeChecked();
  await terms.check();
  await keepAndProve(page);
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);
  await continueAndBook(page);
  await expect.poll(() => sent.length).toBe(1);
  expect(leads.map((call) => call.postDataJSON() as Record<string, unknown>)).toEqual([
    expect.objectContaining({ mobile: "9810000000", notice: "landing-line-v1" }),
    expect.objectContaining({ mobile: "9810000001", ad_notice: "ad-measurement-v1" }),
  ]);
  expect(leads[1]?.postDataJSON()).not.toHaveProperty("notice");
  expect(sent[0]?.postDataJSON()).not.toHaveProperty("notice");
});

test("sends a pincode we do not serve on to /book's list", async ({ page }) => {
  await mockApi(page);
  await openGurgaon(page);
  const form = await heroToAnswer(page, UNSERVED.pincode);
  await expect(form.part.getByText("We’re not in Bandra yet")).toBeVisible();

  await form.press(booking.waitlistTitle);
  await expect(page).toHaveURL(/\/book$/);
  await expect(page.getByText("Step 2 · The list")).toBeVisible();
});

// A phone's floor is its tallest state's: Book finding the code ran out, and no new one sent, asks for the number
// again with three lines of why (as /book says it), and still nothing above the field moves.
test("asks for the number again when its code ran out and none could be sent, moving nothing", async ({ page }) => {
  await mockApi(page);
  await servedCalls(page, [{ status: 403, body: { error: { code: "number_not_proved", request_id: "r" } } }]);
  let asked = 0;
  await page.route("**/api/number-code", (route) =>
    ++asked === 1
      ? route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } })
      : route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "r" } } }),
  );
  await openGurgaon(page);
  const form = heroForm(page);
  const rowAt = await top(form.button(booking.next));
  const titleAt = await top(form.title);
  await heroToAnswer(page, SERVED.pincode);
  await form.press(booking.start);

  await expect(form.part.getByText(`${booking.codeExpired} ${referral.errors.rateLimited}`)).toBeVisible();
  await expect(form.mobile).toBeVisible();
  expect(await top(form.button(booking.next))).toBe(rowAt);
  expect(await top(form.title)).toBe(titleAt);
  // The line wraps within its row: Back still ends where the row's button does, not beyond it.
  const rightOf = async (element: Locator) => {
    const box = await element.boundingBox();
    return Math.round((box?.x ?? 0) + (box?.width ?? 0));
  };
  expect(await rightOf(form.button(tryOn.back))).toBe(await rightOf(form.button(booking.next)));
});

// A laptop's floor is its tallest state's: Book refused for want of a connection, two lines beneath the answer.
test("says beneath the answer why Book went nowhere, moving nothing", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/lead/served", (route) => route.abort());
  await openGurgaon(page);
  const form = heroForm(page);
  const titleAt = await top(form.title);
  await heroToAnswer(page, SERVED.pincode);
  await form.press(booking.start);
  await expect(form.part.getByText(referral.errors.network)).toBeVisible();
  expect(await top(form.title)).toBe(titleAt);
});

// After Book sent a new code, Send a new code refused says so in the note's place: one line beneath the boxes.
test("says a new code was refused in the place of the note that one was sent, moving nothing", async ({ page }) => {
  await mockApi(page);
  await servedCalls(page, [{ status: 403, body: { error: { code: "number_not_proved", request_id: "r" } } }]);
  let asked = 0;
  await page.route("**/api/number-code", (route) =>
    ++asked <= 2
      ? route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } })
      : route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "r" } } }),
  );
  await openGurgaon(page);
  const form = heroForm(page);
  const titleAt = await top(form.title);
  await heroToAnswer(page, SERVED.pincode);
  await form.press(booking.start);
  await expect(form.part.getByText(booking.codeRenewed)).toBeVisible();
  // Opened: pressed while the note still pushes it down, Playwright scrolls the button to the page's top itself.
  await form.part.evaluate((part) =>
    Promise.all(part.getAnimations({ subtree: true }).map(({ finished }) => finished.catch(() => null))),
  );
  await form.part.getByRole("button", { name: numberCode.again }).click();
  await expect(form.part.getByText(referral.errors.rateLimited)).toBeVisible();
  await expect(form.part.getByText(booking.codeRenewed)).toHaveCount(0);
  expect(await top(form.title)).toBe(titleAt);
});

test("keeps the number a code went to, and its Change, inside a narrow phone at larger text", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/number-code", (route) => route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } }));
  await openGurgaon(page);
  const form = heroForm(page);
  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await form.mobile.fill("9810000000");
  await form.press(booking.next);
  await expect(form.code).toBeVisible();
  const change = form.button(booking.changeYouLabel);
  const past: string[] = [];
  for (const text of [100, 130])
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const right = await change.evaluate((button, size) => {
        document.documentElement.style.fontSize = `${String(size)}%`;
        return button.getBoundingClientRect().right;
      }, text);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      if (right > width || wide > width) past.push(`${String(width)} px, text at ${String(text)}%`);
    }
  expect(past).toEqual([]);
});

// The one line beneath the boxes says the latest of what went wrong: a new code refused after a wrong one says why no
// code is coming, and the boxes are marked only while the line is about what was typed in them.
test("says why no new code came after a wrong one, marking the boxes only for the wrong one", async ({ page }) => {
  await mockApi(page);
  let asked = 0;
  await page.route("**/api/number-code", (route) =>
    ++asked === 1
      ? route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } })
      : route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "r" } } }),
  );
  await openGurgaon(page);
  const form = heroForm(page);
  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await form.mobile.fill("9810000000");
  await form.press(booking.next);
  await expect(form.code).toBeFocused();
  const titleAt = await top(form.title);
  const wrong = { verified: false, attempts_left: 2 };
  await page.route("**/api/number-code/verify", (route) => route.fulfill({ json: wrong }), { times: 1 });
  await form.code.fill("000000");
  await form.press(booking.confirmNumber);
  await expect(form.part.getByText(numberCode.wrong(2))).toBeVisible();
  await expect(form.code).toHaveAttribute("aria-invalid", "true");
  // The line opens over a moment, taking the link beneath it along: pressed on its way, it is scrolled to and missed.
  await form.part.evaluate((part) =>
    Promise.all(part.getAnimations({ subtree: true }).map(({ finished }) => finished)),
  );

  await form.part.getByRole("button", { name: numberCode.again }).click();
  await expect(form.part.getByText(referral.errors.rateLimited)).toBeVisible();
  await expect(form.part.getByText(numberCode.wrong(2))).toHaveCount(0);
  await expect(form.code).toHaveAttribute("aria-invalid", "false");
  expect(await top(form.title)).toBe(titleAt);
});

// While Continue sends, it says so as /book's does, at the width it had: Back above it stays where it was.
test("holds a step's button at its width while it sends, so nothing beside it moves", async ({ page }) => {
  await mockApi(page);
  let answer: (() => void) | undefined;
  await page.route("**/api/lead", async (route) => {
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    await route.fallback();
  });
  await openGurgaon(page);
  const form = heroForm(page);
  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await form.mobile.fill("9810000000");
  const width = (await size(form.button(booking.next))).width;
  const backAt = await form.button(tryOn.back).boundingBox();

  await form.press(booking.next);
  await expect(form.button(booking.saving)).toBeVisible();
  expect((await size(form.button(booking.saving))).width).toBe(width);
  expect(await form.button(tryOn.back).boundingBox()).toEqual(backAt);
  answer?.();
  await expect(form.code).toBeFocused();
});

// Cloudflare's box holds its hidden token from the first focus and takes no room; should Cloudflare ask the visitor to
// act, its challenge sits beneath the step as far as /book draws it, and the hero grows by it beneath the words.
test("leaves room beneath the step only for a challenge Cloudflare shows, moving nothing", async ({ page }) => {
  await mockApi(page);
  await openGurgaon(page);
  const form = heroForm(page);
  const titleAt = await top(form.title);
  await form.name.click();
  const box = form.part.locator("div:has(> div > input[name=cf-turnstile-response])");
  await expect(box).toBeAttached();
  const gap = async () => {
    const line = await form.part.getByText(/^By booking/).boundingBox();
    return Math.round(((await box.boundingBox())?.y ?? 0) - ((line?.y ?? 0) + (line?.height ?? 0)));
  };
  expect(await gap()).toBe(0);

  await page.evaluate(() => {
    (window as unknown as { turnstileChallenge: () => void }).turnstileChallenge();
  });
  await expect(box).toHaveAttribute("data-challenge");
  expect(await gap()).toBe(8);
  expect(await top(form.title)).toBe(titleAt);

  await page.evaluate(async () => {
    (window as unknown as { turnstileAnswer: () => void }).turnstileAnswer();
    await new Promise(requestAnimationFrame);
  });
  await expect(box).toHaveAttribute("data-challenge");
  expect(await gap()).toBe(8);
  expect(await top(form.title)).toBe(titleAt);
});

// Should Cloudflare hide a challenge again, as a reset it passes without asking may, its room stays, so the step after
// moves nothing either.
test("keeps a challenge's room once Cloudflare hides it again, moving nothing", async ({ page }) => {
  await mockApi(page);
  await openGurgaon(page);
  const form = heroForm(page);
  const titleAt = await top(form.title);
  await form.name.click();
  const box = form.part.locator("div:has(> div > input[name=cf-turnstile-response])");
  await expect(box).toBeAttached();
  await page.evaluate(() => {
    const fake = window as unknown as { turnstileChallenge: () => void; turnstileAnswer: () => void };
    fake.turnstileChallenge();
    fake.turnstileAnswer();
  });
  await expect(box).toHaveAttribute("data-challenge");
  const heroHeight = (await form.part.boundingBox())?.height;

  await page.evaluate(() => {
    (window as unknown as { turnstileHide: () => void }).turnstileHide();
  });
  await expect(box).not.toHaveAttribute("data-challenge");
  expect((await form.part.boundingBox())?.height).toBe(heroHeight);
  expect(await top(form.title)).toBe(titleAt);

  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await expect(form.mobile).toBeVisible();
  expect((await form.part.boundingBox())?.height).toBe(heroHeight);
  expect(await top(form.title)).toBe(titleAt);
});

// A challenge Cloudflare showed stays drawn through every step after it, beneath the step's fields, and the room it
// took is kept, so no step after it moves the hero.
test("keeps a challenge beneath every step after it shows, moving nothing", async ({ page }) => {
  await mockApi(page);
  await openGurgaon(page);
  const form = heroForm(page);
  const titleAt = await top(form.title);
  await form.name.click();
  const box = form.part.locator("div:has(> div > input[name=cf-turnstile-response])");
  await expect(box).toBeAttached();
  await page.evaluate(() => {
    const fake = window as unknown as { turnstileChallenge: () => void; turnstileAnswer: () => void };
    fake.turnstileChallenge();
    fake.turnstileAnswer();
  });
  await expect(box).toHaveAttribute("data-challenge");
  const beneath = async (field: Locator) => {
    const above = await field.boundingBox();
    expect((await box.boundingBox())?.y).toBeGreaterThan((above?.y ?? 0) + (above?.height ?? 0));
    expect(await top(form.title)).toBe(titleAt);
  };

  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await beneath(form.mobile);
  await form.mobile.fill("9810000000");
  await form.press(booking.next);
  await beneath(form.code);
  await form.code.fill(NUMBER_CODE);
  await form.press(booking.confirmNumber);
  await beneath(form.pincode);
  await form.pincode.fill(SERVED.pincode);
  await form.press(referral.pincode.check);
  await expect(form.part.getByText(`We come to ${SERVED.area}`)).toBeVisible();
  await beneath(form.button(booking.start));
});

// A visitor who knows their area by its name sees every area it matches, below the hero, and can pick the last.
test("drops a typed name's areas below the hero, each one there to pick", async ({ page }) => {
  await mockApi(page);
  const places = Array.from({ length: 8 }, (_, at) => ({ name: `Sector ${String(40 + at)}`, pincode: "122010" }));
  await page.route("**/api/served-cities", (route) =>
    route.fulfill({
      json: {
        cities: ["Gurgaon"],
        areas: { Gurgaon: places.map((place) => place.name) },
        places: [...places.slice(0, 7), { name: "Sector 47", pincode: SERVED.pincode }],
      },
    }),
  );
  await openGurgaon(page);
  const form = heroForm(page);
  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await form.mobile.fill("9810000000");
  await form.press(booking.next);
  await form.code.fill(NUMBER_CODE);
  await form.press(booking.confirmNumber);
  await form.pincode.fill("Sector");
  const areas = page.getByRole("listbox", { name: referral.pincode.places });
  await expect(areas.getByRole("option")).toHaveCount(8);
  // A click lands only where the option is drawn, so one the hero cut off could not be picked.
  await areas.getByRole("option").last().click();
  await expect(form.part.getByText(`We come to ${SERVED.area}`)).toBeVisible();
});

// The whole booking, from the hero to /book's visit, on a small phone (the plan's 360, 390 and 1440).
test("books from the hero on a 360 × 640 screen", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390", "a phone's own width");
  await page.setViewportSize({ width: 360, height: 640 });
  const sent = await mockApi(page);
  await openGurgaon(page);
  const form = await heroToAnswer(page, SERVED.pincode);
  await form.press(booking.start);
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();
  await continueAndBook(page);
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]?.postDataJSON()).toMatchObject({ name: "Test Visitor", notice: "landing-line-v1" });
});

// An ad's visitor on a small phone sees the first field and its button without scrolling.
test("shows the first field and its button on a 360 × 640 screen", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390", "a phone's first screen");
  await page.setViewportSize({ width: 360, height: 640 });
  await openGurgaon(page);
  const form = heroForm(page);
  await expect(form.name).toBeInViewport({ ratio: 1 });
  await expect(form.part.getByRole("button", { name: booking.next })).toBeInViewport({ ratio: 1 });
});

// The hero's words sit at its foot: a first frame drawn before its form is in shows them lower, and they jump up as it
// comes in (site/src/pages/areas/[city].astro).
test("holds its first frame until the hero's form is in", async ({ page }) => {
  await openGurgaon(page);
  const heldUntilTheForm = await page.evaluate(() => {
    const expecting = document.head.querySelector<HTMLLinkElement>('link[rel="expect"][blocking="render"]');
    const until = expecting === null ? null : document.getElementById(new URL(expecting.href).hash.slice(1));
    const form = document.querySelector("[data-hero-books] form");
    return (
      until !== null && form !== null && (form.compareDocumentPosition(until) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    );
  });
  expect(heldUntilTheForm).toBe(true);
});

// The hero's form wakes once the page is idle (site/src/components/home/Hero.astro): until then a Next tapped is drawn
// sending and reloads nothing, and the form answers it as it wakes.

/** Gurgaon's page with the hero's form held asleep until `wake`; `stillThisPage` is false once the page reloads. */
async function openAsleep(page: Page) {
  let wake: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    wake = resolve;
  });
  await page.route("**/_astro/HeroForm.*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/areas/gurgaon");
  await page.evaluate(() => {
    (window as Window & { mark?: boolean }).mark = true;
  });
  const form = heroForm(page);
  await expect(form.part.locator("astro-island[ssr]")).toHaveCount(1);
  return {
    form,
    wake,
    stillThisPage: () => page.evaluate(() => (window as Window & { mark?: boolean }).mark === true),
  };
}

test("keeps a name typed before the hero's form has woken, and answers a Next tapped then, where the page then is", async ({
  page,
}) => {
  const { form, wake, stillThisPage } = await openAsleep(page);
  const width = (await size(form.button(booking.next))).width;
  await form.name.fill("Test Visitor");
  await form.press(booking.next);
  await expect(form.button(booking.saving)).toBeVisible();
  expect((await size(form.button(booking.saving))).width).toBe(width);
  // A second tap: the button is marked disabled while it sends, which a tap still reaches.
  await form.button(booking.saving).click({ force: true });
  await expect(form.name).toHaveValue("Test Visitor");
  expect(await stillThisPage()).toBe(true);
  await expect(form.part.locator("astro-island[ssr]")).toHaveCount(1);
  // The visitor reads on, the hero out of sight.
  const below = await form.part.evaluate((hero) => Math.round(hero.getBoundingClientRect().bottom + scrollY + 200));
  await page.evaluate((top) => {
    window.scrollTo({ top, behavior: "instant" });
  }, below);
  const scrolled = await page.evaluate(() => scrollY);
  expect(scrolled).toBe(below);

  wake();
  await expect(form.mobile).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  await expect(form.button(booking.next)).toBeVisible();
  await form.press(tryOn.back);
  await expect(form.name).toHaveValue("Test Visitor");
  expect(await stillThisPage()).toBe(true);
});

test("answers a Next pressed before the form wakes with no name as a tap would, and draws Next again", async ({
  page,
}) => {
  const { form, wake, stillThisPage } = await openAsleep(page);
  await form.name.press("Enter");
  await expect(form.button(booking.saving)).toBeVisible();

  wake();
  await expect(form.part.getByText(referral.form.nameError)).toBeVisible();
  await expect(form.name).toBeFocused();
  await expect(form.button(booking.next)).toBeVisible();
  await expect(form.button(booking.saving)).toHaveCount(0);
  expect(await stillThisPage()).toBe(true);
});

test.describe("on a first visit", () => {
  test.use({ consentBarAsks: true });

  // The ad's first screen asks for nothing but the booking: the cookie bar waits until the hero has gone.
  test("asks about cookies once the hero has scrolled away, never over the form", async ({ page }) => {
    const bar = page.locator("[data-consent-bar]");
    await page.goto("/");
    await expect(bar).toBeVisible();

    await openGurgaon(page);
    await page.waitForLoadState("load");
    await expect(heroForm(page).name).toBeVisible();
    await expect(bar).toBeHidden();
    await page.locator("[data-section=hero]").evaluate((hero) => {
      window.scrollBy(0, hero.getBoundingClientRect().bottom + 1);
    });
    await expect(bar).toBeVisible();
  });
});

test("keeps the home page's two buttons", async ({ page }) => {
  await page.goto("/");
  const part = page.locator("[data-section=hero]");
  await expect(part.getByRole("link", { name: hero.book })).toBeVisible();
  await expect(part.getByRole("link", { name: hero.tryOn })).toBeVisible();
  await expect(part.getByLabel(referral.form.mobile)).toHaveCount(0);
});
