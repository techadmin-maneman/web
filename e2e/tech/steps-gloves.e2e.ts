// A visit's steps under a gloved finger: every control 48 px high at least, the step's own button 56, and those side by
// side 8 px apart, at the narrowest phone and the board's, in both languages. A sheet's head keeps the shared part's 44,
// and a stepper is one track, its 56 px keys at its figure's edges.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { addedOf, DYE, fakeAddOns, SCALP } from "./fake-add-ons.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { JOB_ID, type Step } from "./fixtures.ts";
import { holding, startedThrough } from "./steps-fixtures.ts";

/** What a glove would miss on the screen, or on the sheet over it: each control too low, or too near the next. */
const missed = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const sheet = [...document.querySelectorAll("dialog[open]")].at(-1);
    const within = sheet ?? document.querySelector("main") ?? document.body;
    const boxes = [...within.querySelectorAll<HTMLElement>("button, a[href], label:has(input), textarea")]
      .filter((each) => each.checkVisibility() && each.closest("[aria-hidden=true]") === null)
      .map((each) => {
        const box = each.getBoundingClientRect();
        // What a finger reaches past a small button's edge (packages/ui/button.module.css).
        const reach = getComputedStyle(each, "::after");
        const more = reach.position === "absolute" && reach.content !== "none" ? parseFloat(reach.height) : 0;
        return {
          name: (each.getAttribute("aria-label") ?? each.textContent).trim().slice(0, 40),
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          high: Math.max(box.height, Number.isNaN(more) ? 0 : more),
          least: each.closest("[data-panel-head]") === null ? 48 : 44,
          stepper: box.height === 56 && (box.width === 56 || box.width === 52),
          foot: each.closest("[data-page-foot]") !== null,
        };
      })
      .filter((each) => each.right > each.left);
    const low = boxes
      .filter((each) => each.high < each.least - 0.5)
      .map((each) => `${each.name}: ${String(each.high)}`);
    const near = boxes.flatMap((one, at) =>
      boxes.slice(at + 1).flatMap((two) => {
        const level = Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > 1;
        const gap = Math.max(one.left, two.left) - Math.min(one.right, two.right);
        const least = one.stepper && two.stepper ? 0 : 8;
        // What has scrolled beneath the pinned foot is not beside it.
        return level && one.foot === two.foot && gap < least - 0.5 ? [`${one.name} | ${two.name}: ${String(gap)}`] : [];
      }),
    );
    return [...low, ...near];
  });

const SENT = { url: "https://rzp.io/i/made", paid: false, closed: false };
const TO_CLOSE: readonly Step[] = ["before_photos", "checklist", "consumables", "after_photos"];

const SCREENS: Record<string, { readonly at: string; readonly done: readonly Step[]; readonly over?: Partial<Fake> }> =
  {
    "all steps": { at: "plan", done: ["before_photos"] },
    "the hair patch": {
      at: "piece",
      done: ["before_photos"],
      over: { type: "replacement", kitHairSystems: holding("standard", "MM-STD-5120-A") },
    },
    "the work": { at: "checklist", done: ["before_photos"] },
    consumables: { at: "consumables", done: ["before_photos", "checklist"] },
    "the outcome": { at: "outcome", done: TO_CLOSE },
    "a demo's options": {
      at: "outcome",
      done: ["before_photos", "checklist", "profile"],
      over: { type: "consultation" },
    },
    "the close": { at: "done", done: [...TO_CLOSE, "outcome"], over: { paymentLink: SENT } },
  };

for (const language of ["en", "hi"] as const)
  for (const width of [320, 390])
    test(`a glove finds every control of the steps at ${String(width)} px in ${language}`, async ({ page }) => {
      await page.addInitScript((to) => {
        window.localStorage.setItem("mm-tech-language", to);
      }, language);
      await page.setViewportSize({ width, height: 844 });
      const fake = await fakeTech(page);
      const link = { url: "https://rzp.io/rzp/dye1", sent: true, paid: false };
      await fakeAddOns(page, fake, [SCALP], [{ ...addedOf(DYE), agreed: true, link }]);
      const all: Record<string, string[]> = {};
      for (const [name, { at, done, over }] of Object.entries(SCREENS)) {
        Object.assign(fake, { type: "service", paymentLink: null, ...over });
        startedThrough(fake, ...done);
        if (at === "done") fake.progress = { ...fake.progress, outcome: "partial" };
        await page.goto(`/jobs/${JOB_ID}/${at}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.locator("main").getByRole("button").first()).toBeVisible();
        all[name] = await missed(page);
        // The sheets of the steps: what else the kit holds, and an add-on's two steps.
        if (at !== "plan" && at !== "consumables") continue;
        await page
          .locator(at === "plan" ? "main li button:has(svg)" : "main button:has(svg)")
          .last()
          .click();
        const sheet = page.getByRole("dialog");
        await expect(sheet).toBeVisible();
        all[`${name}, its sheet`] = await missed(page);
        if (at !== "plan") continue;
        await sheet.locator("li button").first().click();
        await expect(sheet.locator("[data-panel-foot] button")).toBeVisible();
        all[`${name}, its sheet's second step`] = await missed(page);
      }
      expect(all).toEqual(Object.fromEntries(Object.keys(all).map((name) => [name, []])));
    });
