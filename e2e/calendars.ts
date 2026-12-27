// How a period's panel (packages/ui/DateRangePanel.tsx) stands on a real screen at every width and text size: inside the
// window, its days a finger's or a mouse's size, no word cut, drawn over another or smaller than the reader's text size
// asks, its last act reached, and nothing moved as the year's months open or the month turns. Walked over every screen
// that opens one: ./ops/calendars.e2e.ts and ./tech/calendars.e2e.ts, and beside the data only one file holds.

import { expect, type Locator, type Page } from "@playwright/test";

/** The windows it is walked in, by how it opens and stands in them: each a test of its own, so none is long. */
export const WINDOWS = {
  "on phones": [
    [320, 800],
    [360, 800],
    [390, 664],
  ],
  // The first is the narrowest beside a phone's.
  "in narrow windows": [
    [601, 900],
    [620, 900],
    [700, 900],
    [768, 900],
  ],
  // The last two: a phone on its side, and a desk's window drawn low.
  "in wide and low windows": [
    [1440, 900],
    [844, 390],
    [1440, 320],
  ],
} as const;
const TEXTS = [1, 1.3, 2];

/** What is wrong with the panel as it stands, in words, for a browser's text `text` times its ordinary size. */
const faultsOf = (panel: Locator, text: number): Promise<string[]> =>
  panel.evaluate((node, text) => {
    const faults: string[] = [];
    const frame = node.closest<HTMLElement>("dialog, [popover]");
    if (frame === null) throw new Error("the panel stands in nothing");
    const own = frame.getBoundingClientRect();
    const { clientWidth: wide } = document.documentElement;
    const sheet = frame.matches("dialog");
    if (own.left < -0.5 || own.right > wide + 0.5 || own.top < -0.5 || own.bottom > window.innerHeight + 0.5)
      faults.push("it is past the window's edge");
    // Words only read out stand in a box of one pixel.
    const isReadOut = (each: HTMLElement | null): boolean =>
      each !== null && each !== frame && (each.offsetWidth === 1 || isReadOut(each.parentElement));
    const shown = [...frame.querySelectorAll<HTMLElement>("*")].filter(
      (each) => getComputedStyle(each).visibility === "visible" && each.getClientRects().length > 0 && !isReadOut(each),
    );
    // The presets of a sheet, one line that scrolls: what is in it may be past its edge.
    const lines = shown.filter(
      (each) => getComputedStyle(each).overflowX === "auto" && each.clientWidth < each.scrollWidth,
    );
    const scrolls = lines.filter(
      (each) => each.querySelector("[aria-pressed]") !== null && !each.querySelector("table"),
    );
    const isInLine = (each: Element) => scrolls.some((line) => line.contains(each));
    for (const line of lines) if (!scrolls.includes(line)) faults.push(`it scrolls sideways: ${line.localName}`);
    if (frame.scrollWidth > frame.clientWidth + 1) faults.push("it scrolls sideways");

    const words = shown.flatMap((each) => {
      const said = [...each.childNodes].filter((one) => one.nodeType === Node.TEXT_NODE && one.textContent?.trim());
      return said.map((one) => {
        const range = document.createRange();
        range.selectNodeContents(one);
        return { each, one, says: one.textContent?.trim() ?? "", at: range.getBoundingClientRect() };
      });
    });
    const seen = words.filter(({ at }) => at.width > 1.5 && at.height > 1.5);
    for (const { each, says, at } of seen) {
      if (parseFloat(getComputedStyle(each).fontSize) < 12 * text - 0.1) faults.push(`"${says}" is drawn small`);
      const holds = (each.closest("button, th, label") ?? each).getBoundingClientRect();
      const isOut = at.left < holds.left - 0.5 || at.right > holds.right + 0.5 || at.bottom > holds.bottom + 0.5;
      if (each.closest("th") === null && isOut) faults.push(`"${says}" is past its own edge`);
      if (!isInLine(each) && (at.left < own.left + 1 || at.right > own.right - 1)) faults.push(`"${says}" is cut`);
    }
    // A word broken inside itself still stands in its room.
    for (const { each, one } of words) {
      for (const { 0: word, index } of (one.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(one, index);
        range.setEnd(one, index + word.length);
        const tops = new Set(
          [...range.getClientRects()].filter(({ width }) => width > 0).map(({ top }) => Math.round(top)),
        );
        if (!isInLine(each) && tops.size > 1) faults.push(`"${word}" is broken in two`);
      }
    }
    // What is scrolled beneath a foot is not seen there: words are held against those they scroll with.
    const scrollerOf = (each: Element | null): Element | null =>
      each === null ||
      each === frame ||
      /auto|scroll/.test(getComputedStyle(each).overflowY) ||
      getComputedStyle(each).position === "sticky"
        ? each
        : scrollerOf(each.parentElement);
    seen.forEach((one, index) => {
      for (const other of seen.slice(index + 1)) {
        if (one.each === other.each || scrollerOf(one.each) !== scrollerOf(other.each)) continue;
        const across = Math.min(one.at.right, other.at.right) - Math.max(one.at.left, other.at.left);
        // A line's box is taller than its letters, so two lines may share a pixel or two.
        const down = Math.min(one.at.bottom, other.at.bottom) - Math.max(one.at.top, other.at.top);
        if (across > 0.5 && down > 4) faults.push(`"${one.says}" is drawn over "${other.says}"`);
        else if (across > -2 && down > 4 && one.each.localName === "th" && other.each.localName === "th")
          faults.push(`"${one.says}" runs into "${other.says}"`);
      }
    });
    for (const box of frame.querySelectorAll("input"))
      if (box.scrollWidth > box.clientWidth) faults.push(`the box cuts "${box.value}"`);

    const day = frame.querySelector("[data-day]")?.getBoundingClientRect();
    if (day === undefined) throw new Error("the panel has no day");
    const isFinger = matchMedia("(pointer: coarse)").matches;
    if (day.width < 39.5 || day.height < (isFinger ? 48 : 40) - 0.5)
      faults.push(`a day is ${String(Math.round(day.width))} by ${String(Math.round(day.height))} px`);
    for (const button of shown.filter((each) => each.matches("button:not([data-day])")))
      if (button.offsetHeight < (isFinger ? 48 : 34) - 0.5)
        faults.push(`"${button.ariaLabel ?? button.textContent}" is ${String(button.offsetHeight)} px high`);
    const tops = [...frame.querySelectorAll("table")].map((month) => {
      const { left, right, top } = month.getBoundingClientRect();
      return { left, right, top };
    });
    const [one, other] = tops;
    if (one !== undefined && other !== undefined && other.left >= one.right && Math.abs(other.top - one.top) > 0.5)
      faults.push("its two months are not level");
    if (!sheet) {
      const acts = [...frame.querySelectorAll<HTMLElement>("button:not(:disabled)")].at(-1);
      acts?.scrollIntoView({ block: "nearest" });
      const last = acts?.getBoundingClientRect();
      const on = last && document.elementFromPoint((last.left + last.right) / 2, (last.top + last.bottom) / 2);
      if (acts === undefined || !on || !acts.contains(on)) faults.push("its last act cannot be reached");
      // A day or a month the keyboard goes to is not left beneath the foot.
      const day = shown.filter((each) => each.matches("[role=grid] button:enabled")).at(-1);
      day?.focus();
      const at = day?.getBoundingClientRect();
      const seenAt = at && document.elementFromPoint((at.left + at.right) / 2, at.bottom - 2);
      if (day === undefined || !seenAt || !day.contains(seenAt)) faults.push("its last day is focused out of sight");
    }
    return [...new Set(faults)];
  }, text);

/** Where the parts that hold the calendar stand, to be the same whatever month or year it shows. */
const placesOf = (panel: Locator): Promise<string> =>
  panel.evaluate((node) => {
    const frame = node.closest<HTMLElement>("dialog, [popover]");
    const { top = 0, height = 0 } = frame?.getBoundingClientRect() ?? {};
    const last = [...(frame?.querySelectorAll("button") ?? [])].at(-1)?.getBoundingClientRect();
    return [top, height, last?.top ?? 0].map(Math.round).join(", ");
  });

/**
 * Holds the panel called `label` in each of the windows and at every text size, on its days and on its year. `opener`
 * brings its button on screen at the width the page then has.
 */
export async function calendarHolds(
  page: Page,
  windows: (typeof WINDOWS)[keyof typeof WINDOWS],
  label: string,
  opener: () => Promise<Locator>,
): Promise<void> {
  const wrong: string[] = [];
  const texted = (text: number) =>
    page.evaluate(async (text) => {
      document.documentElement.style.fontSize = text === 1 ? "" : `${String(text * 100)}%`;
      for (let frame = 0; frame < 3; frame += 1) await new Promise((drawn) => requestAnimationFrame(drawn));
    }, text);
  const panel = page.getByRole("group", { name: label, exact: true });
  const name = panel.getByRole("button", { name: /^[^\d]+ \d{4}$/ }).first();
  const measure = async (text: number, at: string) => {
    for (const fault of await faultsOf(panel, text)) wrong.push(`${at}: ${fault}`);
    const before = await placesOf(panel);
    if ((await name.count()) === 0) return void wrong.push(`${at}: its month's name opens no year`);
    // Scrolled to as a person does, whose wheel or finger says so: brought by the page to the spot last pressed, it would be
    // taken for a second tap there (packages/ui/second-tap.ts).
    await name.scrollIntoViewIfNeeded();
    await name.dispatchEvent("wheel");
    await name.click();
    await expect(panel.getByRole("grid", { name: /^\d{4}$/ })).toBeVisible();
    for (const fault of await faultsOf(panel, text)) wrong.push(`${at}, on the year: ${fault}`);
    const after = await placesOf(panel);
    if (after !== before) wrong.push(`${at}: it moves as the year opens, from ${before} to ${after}`);
    await page.keyboard.press("Escape");
    await expect(name).toBeFocused();
  };
  for (const [width, height] of windows) {
    const size = `${String(width)} x ${String(height)}`;
    await page.setViewportSize({ width, height });
    await (await opener()).click();
    await expect(panel.getByRole("grid").first(), size).toBeVisible();
    await expect(page.locator("dialog[data-unread]"), size).toHaveCount(0);
    for (const text of TEXTS) {
      await texted(text);
      await measure(text, `${size}, text at ${String(text * 100)}%`);
    }
    await texted(1);
    // Escape again closes the panel alone.
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
  expect(wrong, label).toEqual([]);
}
