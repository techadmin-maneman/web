// Room beneath what a panel ends in, where that is a box drawn inside its padding: a fold, or a line that says there is
// nothing (packages/ui/panel.module.css). For whoever may act and whoever may only look, as a panel ends in its acts for
// the one and in what it shows for the other, each fold shut and open. Everybody and everything in it is made up.

import type { Locator, Page } from "@playwright/test";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { calls } from "../../apps/ops/src/content/calls.ts";
import { marketing } from "../../apps/ops/src/content/marketing.ts";
import { expect, test } from "../support.ts";
import { answer, json, type Answers } from "./fixtures.ts";
import { DEMO_BOOKING, TRIES } from "./fixtures/call-kinds.ts";
import { GOOD_CALL, LOW_CALL, UNSCORED_CALL, WAITING, type Reviewed } from "./fixtures/calls.ts";
import { NOW, READ } from "./fixtures/marketing.ts";
import { allBut, signedInLocally } from "./fixtures/whoami.ts";
import { spokenOn } from "./spoken.ts";

const { page: copy } = calls;
const [DESK, PHONE] = [1440, 390];

interface Ends {
  readonly name: string;
  readonly widths: readonly number[];
  readonly path: string;
  /** The panel, by its title. */
  readonly panel: string;
  readonly answers: (mayAct: boolean) => Answers;
}
const ofCall = (name: string, panel: string, call: Reviewed, widths: readonly number[] = [DESK, PHONE]): Ends => ({
  ...{ name, widths, panel, path: `/calls/${call.id}` },
  answers: (mayAct) => ({
    "GET /api/calls": json(WAITING),
    "GET /api/calls/{id}": json({ call: { ...call, mine: mayAct } }),
  }),
});
const ofKind = (name: string, panel: string): Ends => ({
  ...{ name, widths: [DESK], panel, path: `/settings/kinds-of-call/${DEMO_BOOKING.id}` },
  answers: () => ({
    "GET /api/call-kinds/{kind}": json({ kind: DEMO_BOOKING }),
    "GET /api/call-kinds/{kind}/tries": json(TRIES.none),
  }),
});

/** Every panel of the console that ends in a fold, and those whose empty line could be given room twice. */
const ENDS: readonly Ends[] = [
  ofCall("a low call's score", copy.score, LOW_CALL),
  ofCall("a good call's score", copy.score, GOOD_CALL),
  ofCall("the score of a call not scored", copy.score, UNSCORED_CALL),
  ofCall("what was said, folded on a phone", copy.said, LOW_CALL, [PHONE]),
  ofCall("a call no words were kept of", copy.said, { ...LOW_CALL, turns: [] }),
  ofKind("how a kind of call is set up", callKinds.setUp.title),
  ofKind("a kind of call never tried", callKinds.latestTest),
  {
    ...{ name: "marketing's days", widths: [DESK, PHONE], path: "/marketing", panel: marketing.byDay.title },
    answers: () => ({ "GET /api/growth/marketing": json(READ) }),
  },
];

/**
 * The least room between a panel's foot and the last words in it, or the last box set in from its sides: one with an edge,
 * or with a ground unlike what it stands on.
 */
const roomBeneath = (panel: Locator): Promise<number> =>
  panel.evaluate((section) => {
    const its = section.getBoundingClientRect();
    const CLEAR = "rgba(0, 0, 0, 0)";
    const groundOf = (each: Element | null): string => {
      if (each === null) return CLEAR;
      const { backgroundColor } = getComputedStyle(each);
      return backgroundColor === CLEAR ? groundOf(each.parentElement) : backgroundColor;
    };
    const bottoms = [...section.querySelectorAll("*")].flatMap((each) => {
      const box = each.getBoundingClientRect();
      // A title that is read and not shown is a pixel wide, its words running down past it.
      if (box.height === 0 || box.width <= 1 || !each.checkVisibility()) return [];
      const { borderBottomWidth, borderLeftWidth } = getComputedStyle(each);
      const hasEdge = borderBottomWidth !== "0px" && borderLeftWidth !== "0px";
      const isBox = box.left - its.left > 2 && (hasEdge || groundOf(each) !== groundOf(each.parentElement));
      const words = [...each.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
      const lines = words.flatMap((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].map(({ bottom }) => bottom);
      });
      return [...(isBox ? [box.bottom] : []), ...lines];
    });
    return its.bottom - Math.max(...bottoms);
  });

for (const { name, widths, path, panel, answers } of ENDS)
  for (const mayAct of [true, false])
    for (const width of widths)
      test(`leaves room beneath ${name}, for who may ${mayAct ? "act" : "only look"}, at ${String(width)}`, async ({
        page,
      }: {
        page: Page;
      }) => {
        await page.setViewportSize({ width, height: 900 });
        if (path === "/marketing") await page.clock.setFixedTime(NOW);
        await answer(page, {
          "GET /api/whoami": mayAct ? signedInLocally(["Gurgaon"]) : allBut((call) => !call.startsWith("GET ")),
          ...answers(mayAct),
        });
        await page.goto(path);
        const its = page.getByRole("region", { name: panel, exact: true });
        await expect(its).toBeVisible();
        // A panel may read what it holds after the page is in: its shape while it waits is not what it ends in.
        await expect(spokenOn(its)).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        const folds = its.locator("details");
        for (const isOpen of (await folds.count()) === 0 ? [false] : [false, true]) {
          for (const fold of await folds.all()) {
            if ((await fold.evaluate((each: HTMLDetailsElement) => each.open)) === isOpen) continue;
            await fold.locator("summary").click();
          }
          // The fold grows to its height.
          await its.evaluate((each) => Promise.all(each.getAnimations({ subtree: true }).map((one) => one.finished)));
          const [room, how] = [await roomBeneath(its), isOpen ? "open" : "shut"];
          expect(room, how).toBeGreaterThanOrEqual(12);
          expect(room, `${how}, given room twice`).toBeLessThanOrEqual(24);
        }
      });
