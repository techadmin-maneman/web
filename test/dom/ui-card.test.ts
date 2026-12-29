// A card (packages/ui/Card.tsx): one that opens a page is one link round everything in it, and one that does not is
// words alone.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Card } from "../../packages/ui/Card.tsx";

const drawn = (to?: string) => {
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(createElement(Card, { as: "li", to, children: "Rohan Mehta" }));
  return page;
};

it("opens its page from anywhere in it", () => {
  const link = drawn("/clients/1/timeline").querySelector('li[data-ground="card"] > a');
  expect(link?.getAttribute("href")).toBe("/clients/1/timeline");
  expect(link?.textContent).toBe("Rohan Mehta");
});

it("has nothing to press where it opens nothing", () => {
  const card = drawn();
  expect(card.querySelector("a, button")).toBeNull();
  expect(card.textContent).toBe("Rohan Mehta");
});
