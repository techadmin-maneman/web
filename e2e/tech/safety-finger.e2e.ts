// The Safety sheet under a finger (docs/decisions/0248-safety.md): in every state, at any width, language or size of text,
// each control stands in the one place it has, no other part is ever drawn there, "I'm safe" is a finger's width clear of all
// of them, and what is said is whole on the screen. So no finger still down, held again or tapping one spot over and over
// says anything to ops; and a sheet that opens by itself takes no tap meant for what was there before it.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { JOB_ID, todayInIndia } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { atTheDoor } from "./on-phone.ts";
import { startedThrough, stepAction, throughTheTasks } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { toHindi } from "../../apps/tech/src/lang/hindi.ts";
import { plain } from "../../test/node/front-ends/plain-text.ts";

const { safety } = techCopy;

const SOS = "dialog[open] button[aria-describedby]";
const SAFE = "dialog[open] button[data-unhurried]";
const CROSS = "dialog[open] button[aria-label]";
const CALLS = 'dialog[open] a[href^="tel:"]';
/** A finger's width, the least that is touched and the least between "I'm safe" and anything else. */
const FINGER = 48;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The Safety sheet open on a visit, each SOS waiting for `answer` to say what becomes of it. */
async function opened(page: Page): Promise<{ fake: Fake; said: string[]; answer: (how: "goes" | "lost") => void }> {
  const fake = await fakeTech(page);
  /** Each time "I'm safe" left the phone. */
  const said: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/safe")) said.push(request.url());
  });
  await atTheDoor(page);
  startedThrough(fake, "before_photos");
  let waiting = Promise.withResolvers<"goes" | "lost">();
  await page.route("**/api/tech/sos", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const how = await waiting.promise;
    waiting = Promise.withResolvers();
    return how === "goes" ? route.fallback() : route.abort("internetdisconnected");
  });
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await page.locator("header button:has(svg)").last().click();
  await expect(page.locator(SOS)).toBeVisible();
  // Its rise is over, and a press counts.
  await page.waitForTimeout(700);
  return {
    fake,
    said,
    answer: (how) => {
      waiting.resolve(how);
    },
  };
}

/** Writes down where each control of the sheet stands, its touch counted, at every frame from now on. */
const watch = (page: Page) =>
  page.evaluate(
    ([sos, safe, cross, calls, finger]) => {
      const seen: Record<string, string[]> = {};
      Reflect.set(window, "seen", seen);
      const note = (name: string, one: Element) => {
        const zoom = Number(document.documentElement.style.zoom) || 1;
        const { left, top, right, bottom } = one.getBoundingClientRect();
        const wide = Math.max(0, finger - (right - left) / zoom) / 2;
        const tall = Math.max(0, finger - (bottom - top) / zoom) / 2;
        const box = [left / zoom - wide, top / zoom - tall, right / zoom + wide, bottom / zoom + tall];
        const place = box.map((edge) => String(Math.round(edge))).join();
        const places = (seen[name] ??= []);
        if (!places.includes(place)) places.push(place);
      };
      const look = () => {
        for (const [name, selector] of Object.entries({ sos, safe, cross }))
          for (const one of document.querySelectorAll(selector)) note(name, one);
        for (const [at, one] of document.querySelectorAll(calls).entries()) note(`call ${String(at + 1)}`, one);
        requestAnimationFrame(look);
      };
      look();
    },
    [SOS, SAFE, CROSS, CALLS, FINGER] as const,
  );

async function watched(page: Page): Promise<Map<string, Box[]>> {
  const seen = await page.evaluate(() => Reflect.get(window, "seen") as Record<string, string[]>);
  const boxes = (places: string[]) =>
    places.map((place) => {
      const [left = 0, top = 0, right = 0, bottom = 0] = place.split(",").map(Number);
      return { left, top, right, bottom };
    });
  return new Map(Object.entries(seen).map(([name, places]) => [name, boxes(places)]));
}

/** How far one stands from another: 0 or less where they touch. */
const apart = (one: Box, other: Box): number =>
  Math.max(one.left - other.right, other.left - one.right, one.top - other.bottom, other.top - one.bottom);

async function middleOf(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).boundingBox();
  if (box === null) throw new Error(`No ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A finger put down at a place and lifted `ms` later, by the browser's own touches. */
async function touch(page: Page, at: { x: number; y: number }, ms: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await page.waitForTimeout(ms);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

/** Everything the sheet says of an SOS or of "I'm safe". In each state some are in sight, and none of the others. */
const OUTCOMES = {
  sending: safety.sending,
  failed: safety.failed,
  sent: safety.sentBody,
  safe: safety.safeSaid,
  safeFailed: safety.safeFailed,
} as const;
type Outcome = keyof typeof OUTCOMES;

/** Those a person sees whole in the window, by where they are drawn: words kept for a screen reader are not. */
async function inSight(page: Page, language: "en" | "hi"): Promise<string[]> {
  const drawn = await page.locator("dialog[open] p").evaluateAll((lines) =>
    lines
      .filter((line) => {
        const { left, top, right, bottom } = line.getBoundingClientRect();
        const whole = left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight;
        return whole && right - left > 10 && bottom - top > 10;
      })
      .map((line) => line.textContent),
  );
  const shown = drawn.map((line) => plain(line));
  const worded = (words: string) => (language === "hi" ? toHindi(plain(words)) : plain(words));
  return Object.entries(OUTCOMES).flatMap(([name, words]) => (shown.includes(plain(worded(words))) ? [name] : []));
}

/** The controls of the sheet in sight that another part lies over, at their middle or by an edge: a touch there is lost. */
const covered = (page: Page): Promise<string[]> =>
  page.locator("dialog[open] :is(button, a)").evaluateAll((controls) =>
    controls
      .filter((one) => one.checkVisibility({ visibilityProperty: true }))
      .filter((one) => {
        const { left, top, right, bottom } = one.getBoundingClientRect();
        const [x, y, edge] = [(left + right) / 2, (top + bottom) / 2, 4];
        const spots = [
          [x, y],
          [left + edge, y],
          [right - edge, y],
          [x, top + edge],
          [x, bottom - edge],
        ] as const;
        return spots.some(([across, down]) => !one.contains(document.elementFromPoint(across, down)));
      })
      .map((one) => one.ariaLabel ?? one.textContent),
  );

const SIZES = [
  { width: 390, height: 844, zoom: 1 },
  { width: 360, height: 640, zoom: 1.3 },
  { width: 320, height: 568, zoom: 1 },
  { width: 320, height: 568, zoom: 1.3 },
  { width: 360, height: 640, zoom: 1 },
  { width: 375, height: 553, zoom: 1 },
  { width: 375, height: 553, zoom: 1.3 },
  { width: 360, height: 560, zoom: 1 },
  { width: 360, height: 560, zoom: 1.3 },
  { width: 844, height: 390, zoom: 1 },
  { width: 844, height: 390, zoom: 1.3 },
  { width: 800, height: 360, zoom: 1.3 },
] as const;

const enlarge = (page: Page, zoom: number) =>
  page.evaluate((larger) => {
    document.documentElement.style.setProperty("zoom", String(larger));
  }, zoom);

const speaks = (page: Page, language: "en" | "hi") =>
  page.addInitScript((chosen) => {
    window.localStorage.setItem("mm-tech-language", chosen);
  }, language);

for (const language of ["en", "hi"] as const) {
  for (const { width, height, zoom } of SIZES) {
    const at = `${String(width)} by ${String(height)} px, text at ${String(zoom * 100)}%, in ${language}`;
    test(`every control stands in one place of its own, in every state: ${at}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await speaks(page, language);
      const { fake, said, answer } = await opened(page);
      await enlarge(page, zoom);
      await page.waitForTimeout(100);
      await watch(page);
      const safe = page.locator(SAFE);
      const alert = '[role="alert"]';
      /** These words in sight, whole, and none of the others, with nothing on the sheet to scroll for. */
      const says = async (...outcomes: Outcome[]) => {
        await expect.poll(() => inSight(page, language), `in sight: ${outcomes.join()}`).toEqual(outcomes);
        await expect(page.locator(CROSS)).toBeInViewport({ ratio: 1 });
        await expect(page.locator(CALLS).last()).toBeInViewport({ ratio: 1 });
        const hidden = await page.evaluate(() =>
          [...document.querySelectorAll("dialog[open] *")]
            .filter((one) => /auto|scroll/.test(getComputedStyle(one).overflowY))
            .map((one) => one.scrollHeight - one.clientHeight),
        );
        expect(Math.max(0, ...hidden), "to scroll for").toBe(0);
        // At any size: what is said stands in no part that could scroll it away.
        const scrolled = await page.evaluate(
          () =>
            [...document.querySelectorAll('dialog[open] :is([role="status"], [role="alert"])')].filter((said) => {
              for (
                let above = said.parentElement;
                above !== null && above.tagName !== "DIALOG";
                above = above.parentElement
              )
                if (/auto|scroll/.test(getComputedStyle(above).overflowY)) return true;
              return false;
            }).length,
        );
        expect(scrolled, "said in a part that scrolls").toBe(0);
        // One just drawn takes no touch for half a second.
        await expect.poll(() => covered(page), "lain over by another part").toEqual([]);
      };
      await says();

      await touch(page, await middleOf(page, SOS), 3400);
      await says("sending");
      answer("lost");
      await says("failed");

      await touch(page, await middleOf(page, SOS), 3400);
      await says("sending");
      answer("goes");
      await expect(safe).toBeInViewport({ ratio: 1 });
      await says("sent");
      const waits = Promise.withResolvers<undefined>();
      await page.route("**/api/tech/sos/*/safe", async (route) => {
        await waits.promise;
        return route.abort("internetdisconnected");
      });
      await page.waitForTimeout(700);
      await safe.click();
      await expect(safe).toHaveAttribute("aria-busy", "true");
      await says("sent");
      await page.waitForTimeout(500);
      waits.resolve(undefined);
      await says("sent", "safeFailed");
      await page.unroute("**/api/tech/sos/*/safe");
      await page.waitForTimeout(700);
      await safe.click();
      await expect(page.locator(SOS)).toBeVisible();
      await says("safe");
      expect(said).toHaveLength(2);

      await touch(page, await middleOf(page, SOS), 3400);
      await expect(page.locator(`${SOS}[aria-busy]`)).toBeVisible();
      await says("sending");
      const seen = await watched(page);

      // Said over the sign-in, the app closed since.
      answer("lost");
      await says("failed");
      await page.goto("about:blank");
      fake.signedIn = false;
      await page.goto("/");
      await expect(page.locator(`dialog[open] ${alert}`)).toBeVisible();
      await enlarge(page, zoom);
      await page.waitForTimeout(700);
      await watch(page);
      await says("failed");
      const signedOut = await watched(page);
      await touch(page, await middleOf(page, CROSS), 50);
      await expect(page.locator("dialog[open]")).toHaveCount(0);

      expect([...seen.keys()].sort()).toEqual(["call 1", "call 2", "cross", "safe", "sos"]);
      expect([...signedOut.keys()].sort()).toEqual(["call 1", "call 2", "cross"]);
      for (const [name, places] of seen) {
        expect(places, `the places of ${name}`).toHaveLength(1);
        expect(signedOut.get(name) ?? places, `${name} over the sign-in`).toEqual(places);
      }
      for (const [name, [place]] of seen) {
        for (const [other, [its]] of seen) {
          if (name === other || place === undefined || its === undefined) continue;
          const least = name === "safe" || other === "safe" ? FINGER : 0;
          expect(apart(place, its), `between ${name} and ${other}`).toBeGreaterThanOrEqual(least);
        }
      }
    });
  }
}

const COLUMNS = [0.2, 0.8];
const ROWS = [0.1, 0.35, 0.6, 0.85];
/** What of the sheet is tapped, over and over: each control's middle, "I'm safe"'s by the room kept for it, and a grid. */
const TAPPED: readonly (readonly [string, (page: Page) => Promise<{ x: number; y: number }[]>])[] = [
  [
    "each control",
    async (page) => {
      const spots = [];
      for (const each of [SOS, CROSS, "dialog[open] span[data-words]", `${CALLS} >> nth=0`, `${CALLS} >> nth=1`])
        spots.push(await middleOf(page, each));
      return spots;
    },
  ],
  ...ROWS.map(
    (down) =>
      [
        `a row of the sheet, ${String(Math.round(down * 100))}% down`,
        async (page: Page) => {
          const sheet = await page.locator("dialog[open]").boundingBox();
          if (sheet === null) throw new Error("No sheet");
          return COLUMNS.map((across) => ({ x: sheet.width * across, y: sheet.y + sheet.height * down }));
        },
      ] as const,
  ),
];

for (const [name, spotsOf] of TAPPED) {
  test(`tapped every 300 ms from the hold until a minute after its answer, ${name} tells ops nothing`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    // By the page's own clock: a machine that is slow leaves no longer gap between two taps.
    await page.clock.install({ time: new Date(`${todayInIndia()}T04:05:00.000Z`) });
    const { fake, said, answer } = await opened(page);
    await page.clock.pauseAt(new Date(`${todayInIndia()}T04:20:00.000Z`));
    await page.evaluate(() => {
      window.addEventListener("click", (event) => {
        if ((event.target as Element).closest('a[href^="tel:"]') !== null) event.preventDefault();
      });
    });
    const session = await page.context().newCDPSession(page);
    const down = (at: { x: number; y: number }) =>
      session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    const up = () => session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const sos = await middleOf(page, SOS);
    for (const at of await spotsOf(page)) {
      await down(sos);
      await page.clock.runFor(3_100);
      await up();
      for (let tapped = 0; tapped < 203; tapped += 1) {
        if (tapped === 3) {
          answer("goes");
          await expect.poll(() => fake.sos).not.toBeNull();
        }
        // Both seen before the clock moves, or the gap between two taps would be longer than it says.
        await Promise.all([down(at), up()]);
        await page.clock.runFor(300);
      }
      expect(said, `at ${String(Math.round(at.x))}, ${String(Math.round(at.y))}`).toEqual([]);
      expect(fake.sos?.safe).toBe(false);
      // Handled by ops, and the sheet opened afresh for the next.
      fake.sos = null;
      await page.clock.runFor(1_000);
      if (await page.locator(CROSS).isVisible()) await page.locator(CROSS).click();
      await page.clock.runFor(1_000);
      await page.locator("header button:has(svg)").last().click();
      await expect(page.locator(SOS)).toBeVisible();
      await page.clock.runFor(1_000);
    }
  });
}

test("a press that is not taken is not drawn pressed, and one that is taken is", async ({ page }) => {
  await page.clock.install({ time: new Date(`${todayInIndia()}T04:05:00.000Z`) });
  const { answer } = await opened(page);
  await page.clock.pauseAt(new Date(`${todayInIndia()}T04:20:00.000Z`));
  const pressed = async (selector: string) => {
    const at = await middleOf(page, selector);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    const drawn = await page.locator(selector).evaluate((one) => one.matches(":active"));
    // Let go off it, so nothing is pressed.
    await page.mouse.move(at.x, 5);
    await page.mouse.up();
    return drawn;
  };
  const ops = `${CALLS} >> nth=0`;
  expect(await pressed(ops)).toBe(true);
  const sos = await middleOf(page, SOS);
  await page.mouse.move(sos.x, sos.y);
  await page.mouse.down();
  await page.clock.runFor(3_100);
  await page.mouse.up();
  answer("goes");
  await expect(page.locator(SAFE)).toBeVisible();
  expect(await pressed(ops)).toBe(false);
  expect(await pressed(SAFE)).toBe(false);
  await page.clock.runFor(450);
  // The last press was within the half second: a call takes one now, "I'm safe" not yet.
  await page.mouse.click(5, sos.y);
  await page.clock.runFor(100);
  expect(await pressed(ops)).toBe(true);
  expect(await pressed(SAFE)).toBe(false);
  await page.clock.runFor(600);
  expect(await pressed(SAFE)).toBe(true);
});

test("a finger still down, a second hold and a tap where the SOS stood tell ops nothing", async ({ page }) => {
  const { said, answer } = await opened(page);
  const at = await middleOf(page, SOS);
  answer("goes");
  // Held on past the answer, and let go long after what is there now was drawn.
  await touch(page, at, 4600);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  await touch(page, at, 3400);
  for (const down of [-30, 0, 30]) await touch(page, { x: at.x, y: at.y + down }, 60);
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(300);
  expect(said).toEqual([]);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
});

test("a panel that opens by itself under a finger holding the SOS does not end the hold, and lifting it does", async ({
  page,
}) => {
  const { fake, answer } = await opened(page);
  await page.locator(CROSS).click();
  await throughTheTasks(page);
  const land = Promise.withResolvers<undefined>();
  await page.route("**/api/tech/jobs/**", async (route) => {
    if (route.request().method() === "POST") await land.promise;
    return route.fallback();
  });
  await stepAction(page).click();
  await page.locator("header button:has(svg)").last().click();
  await expect(page.locator(SOS)).toBeVisible();
  await page.waitForTimeout(700);
  await touch(page, await middleOf(page, SOS), 3400);
  answer("lost");
  const failed = page.getByRole("alert").filter({ hasText: safety.failed });
  await expect(failed).toBeVisible();
  await page.waitForTimeout(700);

  const at = await middleOf(page, SOS);
  const session = await page.context().newCDPSession(page);
  const finger = (type: "touchStart" | "touchEnd") =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [at] : [] });
  const holding = page.locator(`${SOS}[data-holding]`);
  // Let go early, it is not sent.
  await finger("touchStart");
  await expect(holding).toBeVisible();
  await finger("touchEnd");
  await expect(holding).toHaveCount(0);

  await finger("touchStart");
  await expect(holding).toBeVisible();
  // The step's answer: ops called the visit off.
  fake.supersede = ["status"];
  land.resolve(undefined);
  await expect(page.getByText(techCopy.changed.open)).toBeAttached();
  // The visit is gone beneath the Safety sheet, which stays, the finger still down, with nothing over it.
  const calledOff = page.getByText(techCopy.interrupted.cancelledOf("Rohit M."));
  await expect(calledOff).toHaveCount(0);
  await expect(holding).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: safety.sending })).toBeAttached({ timeout: 4000 });
  await finger("touchEnd");
  answer("goes");
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  await expect(calledOff).toHaveCount(0);
  // Said once the sheet is put away.
  await page.waitForTimeout(700);
  await page.locator(CROSS).click();
  await expect(calledOff).toBeVisible();
});

test("on its side, the sheet is dragged shut by its head, where the words of the location stand", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await opened(page);
  const { x, y } = await middleOf(page, 'dialog[open] [data-panel-foot]:has(> [data-words="' + safety.safe + '"])');
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let by = 20; by <= 240; by += 20)
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + by }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(SOS)).toBeHidden();
});

test("I'm safe takes no tap in the half second it is drawn, and the next one", async ({ page }) => {
  const { said, answer } = await opened(page);
  await page.evaluate((safe) => {
    // Pressed by the page the moment it is drawn, sooner than any finger.
    const drawn = new MutationObserver(() => {
      const button = document.querySelector<HTMLButtonElement>(safe);
      if (button === null) return;
      drawn.disconnect();
      button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    });
    drawn.observe(document.body, { childList: true, subtree: true });
  }, SAFE);
  answer("goes");
  await touch(page, await middleOf(page, SOS), 3400);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  await page.waitForTimeout(700);
  expect(said).toEqual([]);
  await page.locator(SAFE).click();
  await expect(page.getByText(safety.safeSaid)).toBeVisible();
  expect(said).toHaveLength(1);
});

test("the sheet that opens by itself calls nobody by a tap meant for what was there, nor goes by one outside it", async ({
  page,
}) => {
  const { answer } = await opened(page);
  const calls = await middleOf(page, 'dialog[open] a[href="tel:112"]');
  await touch(page, await middleOf(page, SOS), 3400);
  await page.waitForTimeout(600);
  // A tap outside does not put away that it is on its way; the cross does.
  await page.mouse.click(calls.x, 20);
  await expect(page.locator(SOS)).toBeVisible();
  await page.evaluate(() => {
    const followed: number[] = [];
    Reflect.set(window, "followed", followed);
    let drawn = 0;
    new MutationObserver(() => {
      if (document.querySelector("dialog[open]") === null) drawn = 0;
      else if (drawn === 0) drawn = performance.now();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    window.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element).closest('a[href^="tel:"]');
        if (link === null) return;
        const after = performance.now() - drawn;
        // Asked last, once the sheet has had its say.
        window.addEventListener(
          "click",
          (same) => {
            if (!same.defaultPrevented) followed.push(after);
            same.preventDefault();
          },
          { once: true },
        );
        setTimeout(() => {
          if (!event.defaultPrevented && !followed.includes(after)) followed.push(after);
        });
      },
      { capture: true },
    );
  });
  await page.getByRole("button", { name: safety.close, exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.locator(SOS).waitFor({ timeout: 8_000 });
  await page.touchscreen.tap(calls.x, calls.y).catch(() => page.mouse.click(calls.x, calls.y));
  const followed = await page.evaluate(() => Reflect.get(window, "followed") as number[]);
  expect(followed.filter((after) => after < 500)).toEqual([]);
  answer("lost");
});
