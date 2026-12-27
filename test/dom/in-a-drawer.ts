// What a person does in a drawer or a question, and what they see there, for the console's tests: each works on the last
// one opened, else the page.

import { act } from "react";
import { answered } from "./render-hook.ts";

export const settle = async () => {
  for (let turn = 0; turn < 4; turn += 1) await answered();
};
/** The question asked over everything, else the drawer, else the page. */
export const top = (): Element => [...document.querySelectorAll("dialog")].at(-1) ?? document.body;
export const nameOf = (each: Element) => each.getAttribute("aria-label") ?? each.textContent;
export const buttonIn = (within: Element, name: string) =>
  [...within.querySelectorAll("button")].find((each) => nameOf(each) === name);
export async function press(name: string): Promise<void> {
  const button = buttonIn(top(), name);
  if (button === undefined) throw new Error(`no button called ${name}`);
  act(() => {
    button.click();
  });
  await settle();
}
export function type(value: string, at = 0): void {
  const box = top().querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")[at];
  if (box === undefined) throw new Error("no box to type in");
  act(() => {
    const kindOfBox = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(kindOfBox.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
/** Chooses the option at a place in the drawer's first list. */
export function choose(at: number): void {
  const list = top().querySelector("select");
  if (list === null) throw new Error("no list to choose from");
  list.selectedIndex = at;
  list.dispatchEvent(new Event("change", { bubbles: true }));
}
export const alerts = () => [...document.querySelectorAll("[role=alert]")].map((each) => each.textContent);
export const linksIn = (within: Element) =>
  [...within.querySelectorAll("a")].map((each) => [each.textContent, each.getAttribute("href")]);
