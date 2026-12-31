// A list of facts (packages/ui/DescriptionList.tsx), and names over their paragraphs (packages/ui/Definitions.tsx): each a
// name and its value to a screen reader, in every size, drawn whole on a page with no script.

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Definitions } from "../../packages/ui/Definitions.tsx";
import { DescriptionList } from "../../packages/ui/DescriptionList.tsx";

const items = [
  { term: "Used for", details: "Making your look." },
  { term: "Kept for", details: "An hour." },
];

const lists: readonly (readonly [string, ReactElement])[] = [
  ...(["row", "small", "close"] as const).map(
    (size) => [size, createElement(DescriptionList, { size, items })] as const,
  ),
  ["definitions", createElement(Definitions, { items })],
];

it("keeps a way on from a fact among its values: a list of facts holds names and values alone", () => {
  const page = document.createElement("div");
  const change = createElement("button", { type: "button" }, "Change");
  page.innerHTML = renderToStaticMarkup(
    createElement(DescriptionList, { items: [{ term: "Address", details: "14 Palm Court", action: change }] }),
  );
  expect([...page.querySelectorAll("dl > div > *")].map((each) => `${each.localName} ${each.textContent}`)).toEqual([
    "dt Address",
    "dd 14 Palm Court",
    "dd Change",
  ]);
});

it.each(lists)("is a name and its value to each fact: %s", (_name, list) => {
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(list);
  expect(page.querySelectorAll("dl")).toHaveLength(1);
  expect([...page.querySelectorAll("dl > div > *")].map((each) => `${each.localName} ${each.textContent}`)).toEqual([
    "dt Used for",
    "dd Making your look.",
    "dt Kept for",
    "dd An hour.",
  ]);
});
