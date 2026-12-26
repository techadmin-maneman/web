// A row stands on one ground in every state it can be in, to its last cell, in light and in dark: shut, open or chosen,
// each at rest, under the pointer and held down; in a table whose last column holds buttons, one without, a phone's list,
// a list that opens to cards, and the chats. Each ground is told from the one before it, and every word on it is read at
// 4.5:1 as drawn (WCAG 1.4.3). Every name is made up.

import type { Locator, Page } from "@playwright/test";
import { care } from "../../apps/ops/src/content/care.ts";
import { expect, test } from "../support.ts";
import { answer, json } from "./answer.ts";
import { ARJUN, chats, threadOf, type Conversation } from "./fixtures/chats.ts";
import { KITS } from "./fixtures/kits.ts";
import { allBut } from "./fixtures/whoami.ts";
import { openToSend } from "./stock-to-send-fixtures.ts";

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

const ratio = (first: string, second: string): number => {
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
async function three(page: Page, opener: Locator, state: string): Promise<readonly [string, string, string]> {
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

const kits = async (page: Page, mayChange: boolean) => {
  await answer(page, {
    "GET /api/kit-templates": json(KITS),
    ...(!mayChange && {
      "GET /api/whoami": allBut((call) => call.includes("kit") && !call.startsWith("GET ")),
    }),
  });
  await page.goto("/kit-templates");
  return page.getByRole("button", { name: /^Starter kit/ }).first();
};

const OPENS = [
  ["a table with buttons in its last column", 1440, (page: Page) => kits(page, true)],
  ["a table with none", 1440, (page: Page) => kits(page, false)],
  ["a phone's list", 390, (page: Page) => kits(page, true)],
  [
    "a list that opens to cards",
    390,
    async (page: Page) => {
      await openToSend(page);
      return page.getByRole("main").getByRole("button", { name: /^Razor blades/ });
    },
  ],
] as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const [where, width, go] of OPENS) {
    test(`a row that opens is one ground in every state, in ${where}, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const opener = await go(page);
      await expect(opener).toHaveAttribute("aria-expanded", "false");
      const [rest, over, held] = await three(page, opener, "shut");
      await opener.click();
      await expect(opener).toHaveAttribute("aria-expanded", "true");
      const [open, openOver, openHeld] = await three(page, opener, "open");
      expect(held).toBe(openHeld);
      // Each is told from the one the pointer comes to it from.
      const steps = [
        [rest, over],
        [rest, open],
        [over, held],
        [open, openOver],
        [openOver, openHeld],
      ] as const;
      for (const [from, to] of steps) expect.soft(ratio(from, to), `${from} to ${to}`).toBeGreaterThan(1.07);
    });
  }

  test(`the chat open is told from one under the pointer and from the rest, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.clock.setFixedTime("2026-09-21T05:40:00.000Z");
    const late: Conversation = {
      ...ARJUN,
      id: "22222222-2222-4222-8222-222222222222",
      person: { id: "22222222-2222-4222-8222-222222222222", name: "Rohan Bhatia" },
      waiting_since: "2026-09-21T03:00:00.000Z",
      reply_by: "2026-09-21T04:00:00.000Z",
    };
    await answer(page, {
      "GET /api/conversations": json(chats([late, ARJUN])),
      "GET /api/care-team": json({ team: [], me: "asha@maneman.test" }),
      "GET /api/conversations/{id}": json(threadOf(late)),
    });
    await page.goto("/messages");
    const rows = page.getByRole("list", { name: care.chats }).getByRole("button");
    await expect(rows.first()).toHaveAttribute("aria-current", "true");
    const [chosen, chosenOver, chosenHeld] = await three(page, rows.first(), "chosen");
    expect([chosenOver, chosenHeld]).toEqual([chosen, chosen]);
    const [rest, over, held] = await three(page, rows.nth(1), "another");
    expect(held).toBe(chosen);
    // The dark's grounds stand closer to the eye than the light's of the same ratio.
    const least = colorScheme === "dark" ? 1.2 : 1.07;
    expect.soft(ratio(rest, over), "rest and under the pointer").toBeGreaterThan(least);
    expect.soft(ratio(over, chosen), "under the pointer and chosen").toBeGreaterThan(least);
  });
}
