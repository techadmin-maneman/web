// How a track of options (packages/ui/Segmented.tsx) stands on a real screen at every width and text size: nothing past the
// track, its column or the page, no word cut, broken over two lines or smaller than the reader's text size asks, room for
// a finger, and a second row only where one cannot hold the words. Walked over every place that draws one:
// ./tracks.e2e.ts, ./app/tracks.e2e.ts and ./ops/tracks.e2e.ts.

import { expect, type Locator } from "@playwright/test";

const WIDTHS = [320, 360, 390, 768, 1440];
const TEXTS = [1, 1.3, 2];

/** What is wrong with a track as it stands, in words, for a browser's text `text` times its ordinary size. */
const faultsOf = (track: Locator, text: number): Promise<string[]> =>
  track.evaluate((node, text) => {
    const faults: string[] = [];
    const own = node.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(node).paddingLeft);
    if (own.left < -0.5 || own.right > document.documentElement.clientWidth + 0.5)
      faults.push("it is past the page's edge");
    let column = node.parentElement;
    while (column !== null && getComputedStyle(column).display === "contents") column = column.parentElement;
    if (column === null) throw new Error("the track stands in nothing");
    const around = getComputedStyle(column);
    const beside = getComputedStyle(node);
    const line = [around.paddingLeft, around.paddingRight, beside.marginLeft, beside.marginRight].reduce(
      (left, side) => left - parseFloat(side),
      column.clientWidth,
    );
    if (own.width > line + 0.5) faults.push("it is wider than its column");
    const onPhone = window.innerWidth <= 600;
    const pen = document.createElement("canvas").getContext("2d");
    const rows = new Map<number, number>();
    let asked = 0;
    for (const option of node.querySelectorAll("button")) {
      const says = `"${option.textContent}"`;
      const at = option.getBoundingClientRect();
      const style = getComputedStyle(option);
      const across = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      if (at.left < own.left + pad - 0.5 || at.right > own.right - pad + 0.5) faults.push(`${says} is past the track`);
      const reach = getComputedStyle(option, "::after");
      const tall = at.height - parseFloat(reach.top) - parseFloat(reach.bottom);
      const wide = at.width - parseFloat(reach.left) - parseFloat(reach.right);
      if (tall < (onPhone ? 48 : 42) - 0.5 || (onPhone && wide < 43.5))
        faults.push(`${says} answers over ${String(Math.round(wide))} by ${String(Math.round(tall))} px`);
      if (parseFloat(style.fontSize) < 14 * text - 0.1) faults.push(`${says} is drawn at ${style.fontSize}`);
      const [words, count] = option.children;
      if (pen === null || words === undefined) throw new Error(`${says} cannot be measured`);
      // Its words on one line at the weight they have once chosen, and its count beside them.
      pen.font = `600 ${style.fontSize} ${style.fontFamily}`;
      const held = count === undefined ? 0 : count.getBoundingClientRect().width + parseFloat(style.columnGap);
      const whole = across + pen.measureText(words.textContent).width + held;
      asked += whole;
      rows.set(Math.round(at.top), (rows.get(Math.round(at.top)) ?? 0) + whole);
      for (const part of option.children) {
        const range = document.createRange();
        range.selectNodeContents(part);
        const drawn = range.getBoundingClientRect();
        if (drawn.left < at.left + across / 2 - 0.5 || drawn.right > at.right - across / 2 + 0.5)
          faults.push(`${says} is out of its room`);
        if (drawn.top < at.top - 0.5 || drawn.bottom > at.bottom + 0.5) faults.push(`${says} is cut`);
        if (range.getClientRects().length > 1 && whole < line - 2 * pad - 1)
          faults.push(`${says} is broken over two lines`);
      }
    }
    if (rows.size > 1 && asked < line - 2 * pad - 1) faults.push("it takes a second row where one would hold it");
    return faults;
  }, text);

/**
 * Holds the track at every width and text size it is drawn at, then leaves the screen as it was. `roomless` is the one
 * width and text size, "1440 at 2", at which its screen leaves what holds it no room.
 */
export async function trackHolds(
  track: Locator,
  what: string,
  { widths = WIDTHS, roomless }: { widths?: readonly number[]; roomless?: string } = {},
): Promise<void> {
  const page = track.page();
  const opened = page.viewportSize();
  const texted = (text: number) =>
    page.evaluate(async (text) => {
      document.documentElement.style.fontSize = text === 1 ? "" : `${String(text * 100)}%`;
      const frame = () => new Promise((drawn) => requestAnimationFrame(drawn));
      await frame();
      await frame();
    }, text);
  const wrong: string[] = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    for (const text of TEXTS) {
      if (`${String(width)} at ${String(text)}` === roomless) continue;
      await texted(text);
      await expect(track, `${what} at ${String(width)} px`).toBeVisible();
      for (const fault of await faultsOf(track, text))
        wrong.push(`${String(width)} px, text at ${String(text * 100)}%: ${fault}`);
    }
  }
  await texted(1);
  if (opened !== null) await page.setViewportSize(opened);
  expect(wrong, what).toEqual([]);
}
