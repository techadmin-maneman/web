// What a row is drawn on, and how its words read there, at rest, under the pointer and held down: read off the page, as
// e2e/ops/row-grounds.e2e.ts and e2e/app/row-grounds.e2e.ts hold it.

import type { Locator, Page } from "@playwright/test";
import { expect } from "./support.ts";

type Rgb = readonly [number, number, number];

interface Look {
  /** Each ground its cells, or the words of a list's row, are drawn on. */
  readonly grounds: readonly string[];
  /** Its words drawn under 4.5:1, each with its ratio. */
  readonly weak: readonly string[];
}

/** What a row is drawn on, read through whatever is clear above it, and how its words read there. */
const lookOf = (opener: Locator): Promise<Look> =>
  opener.evaluate((button) => {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!pen) throw new Error("no canvas");
    const seen = (colour: string): readonly number[] => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data];
    };
    const row = button.closest("tr") ?? button;
    /** The colour behind a part: its own, else that of what holds it, a list's row painting its ground on ::before. */
    const behind = (part: Element | null): readonly number[] => {
      for (let at = part; at; at = at.parentElement) {
        const fills =
          at === row && row === button
            ? [getComputedStyle(at, "::before"), getComputedStyle(at)]
            : [getComputedStyle(at)];
        for (const fill of fills) {
          const colour = seen(fill.backgroundColor);
          if (colour[3] === 255) return colour.slice(0, 3);
        }
      }
      return [255, 255, 255];
    };
    const light = (colour: readonly number[]) => {
      const [red = 0, green = 0, blue = 0] = colour
        .map((value) => value / 255)
        .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05;
    };
    const words = [...row.querySelectorAll("*")].filter(
      (part) =>
        part.checkVisibility() &&
        part.getBoundingClientRect().width > 1 &&
        [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()),
    );
    const cells = row === button ? [row] : [...row.children];
    return {
      grounds: [...new Set(cells.map((cell) => behind(cell).join(" ")))],
      weak: words.flatMap((part) => {
        const [ink, ground] = [light(seen(getComputedStyle(part).color)), light(behind(part))];
        const read = Math.max(ink, ground) / Math.min(ink, ground);
        return read < 4.5 ? [`${part.textContent}: ${read.toFixed(2)}`] : [];
      }),
    };
  });

export const ratio = (first: string, second: string): number => {
  const light = (ground: string) => {
    const [red, green, blue] = ground
      .split(" ")
      .map((value) => Number(value) / 255)
      .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)) as unknown as Rgb;
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05;
  };
  const [one, other] = [light(first), light(second)];
  return Math.max(one, other) / Math.min(one, other);
};

/** The row at rest, under the pointer and held down: one ground in each, its words read, and the three grounds. */
export async function three(page: Page, opener: Locator, state: string): Promise<readonly [string, string, string]> {
  const grounds: string[] = [];
  for (const how of ["at rest", "under the pointer", "held down"]) {
    if (how === "at rest") await page.mouse.move(1, 1);
    if (how === "under the pointer") await opener.hover();
    if (how === "held down") await page.mouse.down();
    const look = await lookOf(opener);
    expect.soft(look, `${state}, ${how}`).toEqual({ grounds: [expect.any(String)], weak: [] });
    grounds.push(look.grounds[0] ?? "");
  }
  // Let go elsewhere, so the press does nothing.
  await page.mouse.move(1, 1);
  await page.mouse.up();
  const [rest = "", over = "", held = ""] = grounds;
  return [rest, over, held];
}
