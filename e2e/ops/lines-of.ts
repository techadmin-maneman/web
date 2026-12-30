// The words of an element line by line, as the page breaks them.

import type { Locator } from "@playwright/test";
import { plainSpaces } from "../../packages/web-kit/kept-whole.ts";

export async function linesOf(words: Locator): Promise<string[]> {
  const lines = await words.evaluate((element) => {
    const found: { top: number; text: string }[] = [];
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node !== null; node = walk.nextNode())
      for (let at = 0; at < (node.textContent ?? "").length; at += 1) {
        const letter = document.createRange();
        letter.setStart(node, at);
        letter.setEnd(node, at + 1);
        const { top, width } = letter.getBoundingClientRect();
        const last = found.at(-1);
        if (last !== undefined && (width === 0 || Math.abs(last.top - top) < 4)) last.text += letter.toString();
        else found.push({ top, text: letter.toString() });
      }
    return found.map(({ text }) => text);
  });
  return lines.map((line) => plainSpaces(line).trim());
}
