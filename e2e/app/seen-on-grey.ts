// What stands straight on the app's grey and is filled with that grey, or so near it that nobody sees it, where its shape
// is what says it is there: a loading block, a picture's room, a control. Words that stand on the grey by themselves, as
// an empty page's do, are read without one. Read off the page, whichever token gave each its fill.

import type { Page } from "@playwright/test";

/** The faintest step from the grey that is seen: white on it is 1.11, the loading blocks' shade 1.03. */
const SEEN = 1.06;

/** Each part of the page, or of the sheet over it, that is lost on the grey, with its fill. */
export const lostOnGrey = (page: Page): Promise<string[]> =>
  page.evaluate((least) => {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!pen) throw new Error("no canvas");
    const solid = (colour: string): readonly number[] | null => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, clear = 0] = pen.getImageData(0, 0, 1, 1).data;
      return clear === 255 ? [red, green, blue] : null;
    };
    const light = (colour: readonly number[]) => {
      const [red = 0, green = 0, blue = 0] = colour
        .map((value) => value / 255)
        .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05;
    };
    const probe = document.createElement("i");
    probe.style.background = "var(--cool-100)";
    document.body.append(probe);
    const grey = String(solid(getComputedStyle(probe).backgroundColor));
    probe.remove();
    const top = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
    const lost = new Set<string>();
    for (const part of top.querySelectorAll<HTMLElement>("*")) {
      const { width, height, bottom } = part.getBoundingClientRect();
      // What is itself the ground, or a bar of it that stays as the page moves under it.
      const isGround = part.dataset.ground === "page" || ["sticky", "fixed"].includes(getComputedStyle(part).position);
      const isShape =
        part.matches("button, a, label, select, textarea, [data-lost]") ||
        part.querySelector("img, input, [data-lost]") !== null;
      const isWords = part.textContent.trim() !== "" && !isShape;
      // The link past the menu waits above the window.
      if (width < 8 || height < 8 || bottom <= 0 || isGround || isWords || !part.checkVisibility()) continue;
      for (const at of [null, "::before", "::after"] as const) {
        const look = getComputedStyle(part, at);
        const fill = at !== null && look.content === "none" ? null : solid(look.backgroundColor);
        const isEdged = parseFloat(look.borderTopWidth) > 0 || look.boxShadow !== "none";
        if (fill === null || isEdged) continue;
        let behind: readonly number[] | null = null;
        for (let on = at === null ? part.parentElement : part; on && !behind; on = on.parentElement) {
          // One it covers whole is not seen.
          const under = on.getBoundingClientRect();
          const isCovered = on !== part && under.width < width + 3 && under.height < height + 3;
          behind = isCovered ? null : solid(getComputedStyle(on).backgroundColor);
        }
        if (behind === null || String(behind) !== grey) continue;
        const [one, other] = [light(fill), light(behind)];
        if (Math.max(one, other) / Math.min(one, other) < least) {
          lost.add(`${part.tagName.toLowerCase()}.${part.getAttribute("class") ?? ""}${at ?? ""}: ${String(fill)}`);
        }
      }
    }
    return [...lost];
  }, SEEN);
