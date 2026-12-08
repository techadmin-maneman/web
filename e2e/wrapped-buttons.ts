// The buttons on a page whose words run onto a second line: a label too long for its button, which a phone shows
// as two ragged lines. Words a screen reader alone hears, in a box a pixel wide, are not drawn and do not count. A row
// of a list has a line beneath its title, so each is held to one line of its own.

import type { Page } from "@playwright/test";

/** Each drawn button, or link drawn as one, whose words take more than one line: its words and width. */
export function wrappedButtons(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const control of document.querySelectorAll<HTMLElement>('button, [role="button"], a[class*="button" i]')) {
      const box = control.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || getComputedStyle(control).visibility === "hidden") continue;
      const isRow = control.matches("li > button");
      const lines = new Map<Element, number[]>();
      const words = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
      for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
        const parent = node.parentElement;
        if (parent === null || (node.textContent ?? "").trim() === "" || parent.getBoundingClientRect().width <= 1) {
          continue;
        }
        const label = isRow ? parent : control;
        const tops = lines.get(label) ?? [];
        lines.set(label, tops);
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) {
          if (line.width > 1 && !tops.some((top) => Math.abs(top - line.top) < 6)) tops.push(line.top);
        }
      }
      const wraps = [...lines.values()].some((tops) => tops.length > 1);
      if (wraps) found.push(`"${control.innerText.trim()}", ${String(Math.round(box.width))} px wide`);
    }
    return found;
  });
}
