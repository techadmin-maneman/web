// A box, its label above it and its words beneath, each a gap apart that is one size on every surface: a screen that
// adds a gap of its own, or takes a paragraph's margin away, stands a form's boxes out of level.

import { expect, type Locator, type Page } from "@playwright/test";

/** The room above a box and beneath it, in px: --field-gap (packages/ui/base.css). */
const GAP = 6;

/** Each box under a label and each line of words under a box stands that room away, `least` of them at least. */
export async function expectBoxRooms(within: Page | Locator, least: number): Promise<void> {
  const boxes = within.locator("input:not([type=checkbox], [type=radio], [type=file]), select, textarea");
  const rooms = await boxes.evaluateAll((all) =>
    all.flatMap((box) => {
      if (!(box instanceof HTMLInputElement || box instanceof HTMLSelectElement || box instanceof HTMLTextAreaElement))
        return [];
      // Its edge is its own, or its holder's where a prefix or a unit stands in it too.
      let edged: Element = box;
      while (parseFloat(getComputedStyle(edged).borderTopWidth) === 0 && edged.parentElement !== null)
        edged = edged.parentElement;
      const { top, bottom } = edged.getBoundingClientRect();
      const above = [...(box.labels ?? [])]
        .map((label) => label.getBoundingClientRect())
        .filter((label) => label.height > 4 && label.bottom <= top)
        .map((label) => top - label.bottom);
      const beneath = ["hint", "error"].flatMap((kind) => {
        const words = document.getElementById(`${box.id}-${kind}`);
        if (words === null) return [];
        return [words.getBoundingClientRect().top + parseFloat(getComputedStyle(words).paddingTop) - bottom];
      });
      const name = box.labels?.[0]?.innerText ?? box.id;
      return [...above, ...beneath].map((room) => ({ name, room: Math.round(room) }));
    }),
  );
  expect(rooms.filter(({ room }) => room !== GAP)).toEqual([]);
  expect(rooms.length).toBeGreaterThanOrEqual(least);
}
