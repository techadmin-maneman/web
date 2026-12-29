// The link past the navigation (packages/ui/SkipLink.tsx): to the screen's main, and nowhere while there is none.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SkipLink } from "../../packages/ui/SkipLink.tsx";

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
});

function skip(): HTMLElement | null {
  act(() => {
    root.render(createElement(SkipLink, { children: "Skip" }));
  });
  const link = host.querySelector("a");
  link?.focus();
  act(() => {
    link?.click();
  });
  return link;
}

it("puts the keyboard on the screen's main, the address as it was", () => {
  const main = document.body.appendChild(document.createElement("main"));
  const before = window.location.href;
  skip();
  expect(document.activeElement).toBe(main);
  expect(window.location.href).toBe(before);
});

it("keeps the keyboard while the screen has no main yet", () => {
  const link = skip();
  expect(document.activeElement).toBe(link);
});
