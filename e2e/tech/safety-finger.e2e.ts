// The Safety sheet under a finger (docs/decisions/0248-safety.md): the SOS stands in one place whatever is said above it,
// and nothing that ends an alarm ever stands where it stood or near it, at any width, language or size of text; a finger
// still down on it, held a second time or tapping there says nothing to ops; and a sheet that opens by itself takes no
// tap meant for what was there before it.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { JOB_ID } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { atTheDoor } from "./on-phone.ts";
import { startedThrough } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const { safety } = techCopy;

const SOS = "dialog[open] button[aria-describedby]";
/** "I'm safe": the one button with words of its own that is not the SOS. */
const SAFE = "dialog[open] button:not([aria-label], [aria-describedby], :disabled)";
/** A finger's width. */
const CLEAR = 48;

interface Edges {
  readonly top: number;
  readonly bottom: number;
}
type Seen = Record<"sos" | "safe" | "cross" | "calls", Edges[]>;

/** The Safety sheet open on a visit, each SOS waiting for `answer` to say what becomes of it. */
async function opened(page: Page): Promise<{ said: string[]; answer: (how: "goes" | "lost") => void }> {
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
    said,
    answer: (how) => {
      waiting.resolve(how);
    },
  };
}

/** Writes down where each control of the sheet stands at every frame from now on. */
const watch = (page: Page) =>
  page.evaluate(
    ([sos, safe]) => {
      const seen: Record<string, { top: number; bottom: number }[]> = { sos: [], safe: [], cross: [], calls: [] };
      Reflect.set(window, "seen", seen);
      const looks: Record<string, string> = {
        sos,
        safe,
        cross: "dialog[open] button[aria-label]",
        calls: 'dialog[open] a[href^="tel:"]',
      };
      const look = () => {
        for (const [name, selector] of Object.entries(looks)) {
          for (const each of document.querySelectorAll(selector)) {
            const { top, bottom } = each.getBoundingClientRect();
            const list = seen[name];
            if (list?.some((one) => one.top === top && one.bottom === bottom) === false) list.push({ top, bottom });
          }
        }
        requestAnimationFrame(look);
      };
      look();
    },
    [SOS, SAFE] as const,
  );
const watched = (page: Page) => page.evaluate(() => Reflect.get(window, "seen") as Seen);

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

const SIZES = [
  { width: 390, height: 844, zoom: 1 },
  { width: 360, height: 640, zoom: 1.3 },
  { width: 320, height: 568, zoom: 1 },
  { width: 320, height: 568, zoom: 1.3 },
] as const;

for (const language of ["en", "hi"] as const) {
  for (const { width, height, zoom } of SIZES) {
    const at = `${String(width)} px, text at ${String(zoom * 100)}%, in ${language}`;
    test(`nothing that ends an alarm stands where the SOS stood: ${at}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript((chosen) => {
        window.localStorage.setItem("mm-tech-language", chosen);
      }, language);
      const { said, answer } = await opened(page);
      await page.evaluate((larger) => {
        document.documentElement.style.setProperty("zoom", String(larger));
      }, zoom);
      await page.waitForTimeout(100);
      await watch(page);
      const sos = page.locator(SOS);
      const safe = page.locator(SAFE);
      // The SOS and what became of it, whole in the window with nothing to scroll for either.
      const whole = async (words?: string) => {
        await expect(sos).toBeInViewport({ ratio: 1 });
        if (words !== undefined) await expect(page.locator(`dialog[open] ${words}`)).toBeInViewport({ ratio: 1 });
      };
      await whole();

      await touch(page, await middleOf(page, SOS), 3400);
      await expect(page.locator('dialog[open] [role="status"]')).toBeVisible();
      await whole('[role="status"]');
      answer("lost");
      await expect(page.locator('dialog[open] [role="alert"]')).toBeVisible();
      await whole('[role="alert"]');

      await touch(page, await middleOf(page, SOS), 3400);
      answer("goes");
      await expect(safe).toBeInViewport({ ratio: 1 });
      await expect(page.locator('dialog[open] [role="status"]')).toBeInViewport({ ratio: 1 });
      await page.route("**/api/tech/sos/*/safe", (route) => route.abort("internetdisconnected"));
      await page.waitForTimeout(700);
      await safe.click();
      await expect(page.locator('dialog[open] [role="alert"]')).toBeVisible();
      await page.unroute("**/api/tech/sos/*/safe");
      await page.waitForTimeout(700);
      await safe.click();
      await expect(sos).toBeVisible();
      await whole();
      expect(said).toHaveLength(2);

      const seen = await watched(page);
      expect(seen.sos.length).toBeGreaterThan(0);
      expect(seen.safe.length).toBeGreaterThan(0);
      const top = Math.min(...seen.sos.map((one) => one.top));
      const bottom = Math.max(...seen.sos.map((one) => one.bottom));
      const apart = (one: Edges) => Math.max(top - one.bottom, one.top - bottom);
      expect(Math.min(...seen.safe.map(apart)), "between the SOS and I'm safe").toBeGreaterThanOrEqual(CLEAR);
      expect(Math.min(...seen.cross.map(apart)), "between the SOS and the cross").toBeGreaterThanOrEqual(0);
      expect(Math.min(...seen.calls.map(apart)), "between the SOS and the calls").toBeGreaterThanOrEqual(0);
    });
  }
}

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
