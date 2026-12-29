// A list of facts (packages/ui/DescriptionList.tsx): each a name and its value to a screen reader, in every size, drawn
// whole on a page with no script.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DescriptionList } from "../../packages/ui/DescriptionList.tsx";

it("is a name and its value to each fact, in every size", () => {
  for (const size of ["row", "small", "close", "prose"] as const) {
    const page = document.createElement("div");
    const items = [
      { term: "Used for", details: "Making your look." },
      { term: "Kept for", details: "An hour." },
    ];
    page.innerHTML = renderToStaticMarkup(createElement(DescriptionList, { size, items }));
    expect(page.querySelectorAll("dl"), size).toHaveLength(1);
    expect([...page.querySelectorAll("dl > div > *")].map((each) => `${each.localName} ${each.textContent}`)).toEqual([
      "dt Used for",
      "dd Making your look.",
      "dt Kept for",
      "dd An hour.",
    ]);
  }
});
