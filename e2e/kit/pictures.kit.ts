// Pictures of the library's page (packages/ui/shown/LibraryPage.tsx) in each surface's look, compared with those kept in
// docs/fidelity/kit: one a group, one for each thing that opens, and the page held at larger text.

import { expect, test, type Page } from "@playwright/test";
import { STILL } from "../../scripts/lib/still.ts";
import { holds } from "../holds.ts";
import { ringUnseen, spilt, strayed, stretched, unshown, widths } from "./judge.ts";
import { KNOWN, type Known } from "./known.ts";
import { KIT_LOOKS } from "./looks.ts";
import { PLANTED, PLANTED_IN } from "./planted.ts";
import { undrawn } from "./rules.ts";

const GROUPS = [
  "buttons",
  "sheets",
  "boxes",
  "ticks",
  "days",
  "choices",
  "messages",
  "lists",
  "tables",
  "facts",
  "page",
  "marks",
  "pictures",
] as const;

/** What each marked state turns on in the browser: a pressed control has the pointer over it, too. */
const PSEUDO = {
  hover: ["hover"],
  active: ["active", "hover"],
  "focus-visible": ["focus", "focus-visible"],
} as const;

/** The samples that do not fit the narrowest phone at larger text, by part and state. It may only get shorter. */
const TOO_WIDE = [
  ["DateStrip", "Chosen"],
  ["DateStrip", "Empty"],
  ["DateStrip", "Keyboard focus"],
  ["ToggleButton", "A long name"],
  ["Table", "Chosen"],
  ["ChooseHead", "At rest"],
  ["ChooseRow", "At rest"],
  ["ChosenActions", "At rest"],
  ["TabBar", "Chosen"],
  ["TabBarItem", "Pressed"],
  ["TabBarItem", "Keyboard focus"],
  ["NavAccount", "At rest"],
  ["NavAccount", "Keyboard focus"],
  ["TimelineKinds", "Chosen"],
  // Wider than its box by design, as the hours beneath are.
  ["TableScroll", "Plain: Keyboard focus"],
  ["DayTimeline", "At rest"],
  ["DayTimeline", "Pointer over"],
  ["DayTimeline", "Keyboard focus"],
].map(([part, state]) => `[data-part="${String(part)}"] [data-state="${String(state)}"]`);

/**
 * The technician app scrolls in a frame one screen tall, which a picture would cut its page at; and the site's own
 * header, fixed over the page, and its footer are no part of the library.
 */
const WHOLE = `#root { height: auto !important; overflow: visible !important; }
  body:has([data-library]) > :is(header, footer) { display: none !important; }`;

/**
 * An icon's words (packages/ui/ActionTips.tsx), out of every picture but their own: what opens takes the keyboard to its
 * cross, whose words show until the panel scrolls or is sized, which may be before the picture or after it.
 */
const NO_TIP = `[popover="manual"][aria-hidden="true"] { visibility: hidden !important; }`;

const lookOf = (name: string) => {
  const look = KIT_LOOKS.find((each) => each.name === name);
  if (look === undefined) throw new Error(`no look is named ${name}`);
  return look;
};

/**
 * Draws the page again from nothing. A box that takes its look from the control in it (`:has`) is not told of a state that
 * is forced, or no longer; and a sheet first drawn on its way in keeps the edges it had then.
 */
async function drawnAfresh(page: Page): Promise<void> {
  await page.locator("[data-library]").evaluate((library: HTMLElement) => {
    library.style.display = "none";
    library.getBoundingClientRect();
    library.style.display = "";
  });
}

/**
 * Turns on the state each sample marks, through the browser's own tools: a mouse can be over one thing at a time. Gives
 * how many it turned on, and the way to turn them all off.
 */
async function force(page: Page): Promise<Readonly<{ forced: number; still: () => Promise<void> }>> {
  const session = await page.context().newCDPSession(page);
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const { root } = await session.send("DOM.getDocument");
  const marked: number[] = [];
  for (const [state, forcedPseudoClasses] of Object.entries(PSEUDO)) {
    const { nodeIds } = await session.send("DOM.querySelectorAll", {
      nodeId: root.nodeId,
      selector: `[data-force="${state}"]`,
    });
    marked.push(...nodeIds);
    for (const nodeId of nodeIds) {
      await session.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [...forcedPseudoClasses] });
    }
  }
  await drawnAfresh(page);
  const still = async () => {
    for (const nodeId of marked) await session.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    // A list that takes the keyboard as it is drawn has it for real.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await drawnAfresh(page);
  };
  return { forced: marked.length, still };
}

/** The page at `asked`, drawn and still. */
async function open(page: Page, look: string, asked: Readonly<Record<string, string>>): Promise<void> {
  const { theme } = lookOf(look);
  const query = new URLSearchParams({ ...asked, ...(theme === "" ? {} : { theme }) });
  await page.goto(`/_kit?${query.toString()}`);
  await page.addStyleTag({ content: `${STILL} ${WHOLE} ${asked.open === "tip" ? "" : NO_TIP}` });
  await page.locator("[data-library]").waitFor();
  // What counts by itself would be drawn as far as it had come: a timer never set has no number.
  expect(await page.evaluate(() => window.setTimeout(() => undefined, 1000)), "a second's timer is held").toBe(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    // The page's own pictures alone: one the site's footer loads as it is scrolled to never comes.
    const own = [...document.querySelectorAll<HTMLImageElement>("[data-library] img")];
    await Promise.all(
      own.map((image) => {
        image.loading = "eager";
        return image.decode().catch(() => undefined);
      }),
    );
  });
  await drawnAfresh(page);
}

/** A control that says it opens has opened, and what it opens has come: a calendar is fetched as it is first asked for. */
async function opened(page: Page, name: string): Promise<void> {
  // A button at work turns its ring a moment after the press (packages/ui/useLate.ts), and a picture is kept once two are
  // alike: both may be taken within that moment.
  if (name.endsWith("-busy")) {
    const ring = page.locator('button[aria-busy="true"] [class*="spinner"]').filter({ visible: true });
    await expect(ring, `${name} shows its button at work`).toHaveCount(1);
  }
  const control = page.locator("[data-library] [aria-expanded]").first();
  if ((await control.count()) === 0) return;
  await expect(control, `${name} is open`).toHaveAttribute("aria-expanded", "true");
  const panel = page.locator(
    'dialog[open], :popover-open, [data-ground="card"]:not([hidden], :empty), [role="listbox"]',
  );
  await expect(panel.filter({ visible: true }).first(), `what ${name} opens`).toBeVisible();
  // A sample that presses something in a sheet does so once the sheet takes a press.
  await expect(page.locator("[data-unread]"), `${name} takes a press`).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  // Before the timers are held below: set after them, it puts its own in their place.
  await page.clock.setFixedTime(new Date("2026-12-23T10:00:00+05:30"));
  // The site's cookie bar is answered already, so it covers nothing (site/src/lib/analytics.ts, CONSENT_KEY).
  await page.addInitScript(() => {
    localStorage.setItem("mm-ad-consent", "denied");
    // What moves on by itself, as a message after its seconds and a held button's count each second, stays as it was drawn
    // for its picture, however slow the machine.
    const soon = window.setTimeout.bind(window);
    window.setTimeout = ((run: () => void, after = 0) => (after < 1000 ? soon(run, after) : 0)) as typeof setTimeout;
    // A picture of a whole page tells it, for a moment, that it is 1 px wide: a part that draws itself anew for a phone
    // would lose the state forced on it.
    MediaQueryList.prototype.addEventListener = () => undefined;
  });
});

test.describe("under the build's own policy", () => {
  // The pictures are taken with it off, which would hide a page it refuses to draw.
  test.use({ bypassCSP: false });

  test("the page opens", async ({ page }) => {
    await page.goto("/_kit");
    await expect(page.locator("[data-group]")).toHaveCount(GROUPS.length);
    // The last thing to scroll it is the form refused as it is drawn.
    await expect(page.locator('[data-part="AddForm"] [role="alert"]')).toHaveCount(1);
    const top = await page.locator("[data-library] > h1").evaluate(async (title) => {
      for (let drawn = 0; drawn < 3; drawn += 1) await new Promise(requestAnimationFrame);
      return title.getBoundingClientRect().top;
    });
    expect(top, "it opens at its top").toBeGreaterThanOrEqual(0);
  });
});

for (const group of GROUPS) {
  test(group, async ({ page }, { project }) => {
    await open(page, project.name, { group });
    const { forced } = await force(page);
    // What opens over the page would cover every sample beneath it: it has a picture of its own.
    await expect(page.locator("dialog:modal, :popover-open")).toHaveCount(0);
    await expect(page.locator("[data-group]")).toHaveCount(1);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(height, "the tallest picture Chromium draws whole").toBeLessThan(16_384);
    // The whole page from its top: scrolled to, a group this tall lands part of a pixel out, and its words with it.
    await expect(page).toHaveScreenshot(`${group}.png`, { fullPage: true });
    // A control drawn anew since then is without its state, in the picture too.
    await expect(page.locator("[data-force]"), "the controls whose state is forced").toHaveCount(forced);
  });
}

/** Every line found is let stand, and every line let stand is found. */
function settles(found: readonly string[], known: readonly Known[]): void {
  const unknown = found.filter((line) => !known.some((each) => line.startsWith(each.line)));
  expect.soft(unknown, "a state that looks as at rest, or a sample that is cut or stretched").toEqual([]);
  const mended = known.filter(({ line }) => !found.some((each) => each.startsWith(line)));
  expect.soft(mended, "mended: take it off the list").toEqual([]);
}

for (const group of GROUPS) {
  test(`${group}, each state shown`, async ({ page }, { project }) => {
    await open(page, project.name, { group });
    const { still } = await force(page);
    const found = [
      ...(await spilt(page, "[data-state] > div")),
      ...(await stretched(page)),
      ...(await strayed(page)),
      ...(await unshown(page, still)),
    ];
    const parts = await page
      .locator("[data-part]")
      .evaluateAll((all: HTMLElement[]) => all.map((part) => part.dataset.part ?? ""));
    const known = KNOWN.filter(
      ({ line, looks }) =>
        looks.some((look) => look === project.name) && parts.some((part) => line.startsWith(`${part}:`)),
    );
    settles(found, known);
  });
}

for (const { change, group, css, named } of PLANTED) {
  test(`planted: ${change}`, async ({ page }, { project, config }) => {
    test.skip(project.name !== PLANTED_IN, "planted in one look");
    test.skip(config.updateSnapshots !== "none", "a run that writes the pictures would keep this one");
    await open(page, project.name, { group });
    const { still } = await force(page);
    await page.addStyleTag({ content: css });
    const compared = expect(page).toHaveScreenshot(`${group}.png`, { fullPage: true });
    await expect(compared, "the comparison fails it").rejects.toThrow(/pixels \(ratio .+\) are different/);
    if (named === undefined) return;
    const found = [...(await stretched(page)), ...(await strayed(page)), ...(await unshown(page, still))];
    expect(
      found.filter((each) => each.startsWith(named)),
      "the judge names it",
    ).not.toEqual([]);
  });
}

test("each look drawn", async ({ page }, { project }) => {
  await open(page, project.name, {});
  // The last to be drawn: the form refused as it is shown.
  await expect(page.locator('[data-part="AddForm"] [role="alert"]')).toHaveCount(1);
  expect(await undrawn(page), "a rule for the pointer, a press or the keyboard, and no sample in that state").toEqual(
    [],
  );
});

test("what opens", async ({ page }, { project }) => {
  await open(page, project.name, {});
  const names = await page
    .locator("a[data-opens]")
    .evaluateAll((links) => links.map((link) => link.getAttribute("data-opens") ?? ""));
  expect(names.length).toBeGreaterThan(0);
  const closed = await widths(page);
  const unseen: string[] = [];
  for (const name of names) {
    await open(page, project.name, { open: name });
    await opened(page, name);
    // Only where a sample marks one: drawing the page again takes the keyboard from what has opened.
    if ((await page.locator("[data-force]").count()) > 0) await force(page);
    for (const [control, [width = 0]] of await widths(page)) {
      expect.soft(closed.get(control) ?? [], `${name}: "${control}" is as wide open as closed`).toContain(width);
    }
    const list = page.locator('[role="listbox"]').filter({ visible: true });
    // One with its box in the panel beside it, or with none, has the panel's width.
    const above = page.locator('[role="combobox"]:not(:is(dialog[open], :popover-open) *)').filter({ visible: true });
    if ((await list.count()) > 0 && (await above.count()) > 0) {
      const [its, box] = await Promise.all([list.first().boundingBox(), above.first().boundingBox()]);
      expect.soft(its?.width, `${name}: the list is no wider than its box`).toBeLessThanOrEqual((box?.width ?? 0) + 1);
    }
    const panel = 'dialog[open], :popover-open, [role="listbox"]';
    expect.soft(await spilt(page, panel), `${name}: cut, or past what holds it`).toEqual([]);
    await expect.soft(page).toHaveScreenshot(`open-${name}.png`);
    if (await ringUnseen(page)) unseen.push(`open-${name}: Keyboard focus`);
  }
  settles(
    unseen,
    KNOWN.filter(({ line, looks }) => line.startsWith("open-") && looks.some((look) => look === project.name)),
  );
});

test("larger text", async ({ page }, { project }) => {
  test.skip(!lookOf(project.name).larger, "a phone's look alone");
  await open(page, project.name, {});
  const size = { width: 320, zoom: 1.3 };
  const hidden = (samples: string) => page.addStyleTag({ content: `${samples} { display: none !important; }` });
  const rest = await hidden(TOO_WIDE.join(", "));
  await holds(page, size, "the library's page at 320 px, text at 130%", "[data-library]");
  await rest.evaluate((style) => {
    style.parentNode?.removeChild(style);
  });
  for (const sample of TOO_WIDE) {
    await expect(page.locator(sample), sample).toHaveCount(1);
    // Alone on the page, so what spills is its own.
    const others = await hidden(`[data-state]:not(${sample})`);
    await expect(holds(page, size, sample, sample), `${sample} fits now: take it off the list`).rejects.toThrow();
    await others.evaluate((style) => {
      style.parentNode?.removeChild(style);
    });
  }
});
