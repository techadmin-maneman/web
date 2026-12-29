// What unfolds in place: a box (packages/ui/Disclosure.tsx), a table's row (ExpandRows) and a phone's list row
// (ExpandListRow), each closed, open and open with nothing in it, by the button a keyboard and a screen reader reach.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Disclosure } from "../../packages/ui/Disclosure.tsx";
import { ExpandedRow, ExpandListRow, ExpandRows, useOpened } from "../../packages/ui/ExpandRows.tsx";
import { ListRow, ListRows } from "../../packages/ui/ListRow.tsx";
import { Table } from "../../packages/ui/Table.tsx";

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const draw = (what: ReactNode) => {
  act(() => {
    root.render(what);
  });
};
const button = (name: string) => {
  const found = [...page.querySelectorAll("button")].find((each) => each.textContent.includes(name));
  if (found === undefined) throw new Error(`no button named ${name}`);
  return found;
};
const press = (name: string) => {
  act(() => {
    button(name).click();
  });
};

describe("a fold", () => {
  it("is the browser's own details in every look, so its find and its keyboard open it", () => {
    for (const look of ["box", "site", "ruled"] as const) {
      const markup = renderToStaticMarkup(createElement(Disclosure, { look, summary: "Set-up", children: "Agent" }));
      expect(markup).toMatch(
        /^<details class="[^"]+"[^>]*><summary class="[^"]+">.*Set-up.*<\/summary>.*Agent.*<\/details>$/,
      );
    }
  });

  it("starts open where told to", () => {
    expect(renderToStaticMarkup(createElement(Disclosure, { open: true, summary: "Set-up", children: "" }))).toMatch(
      /^<details class="[^"]+" open=""/,
    );
  });

  it("draws the site's in words alone, with no arrow", () => {
    const markup = renderToStaticMarkup(createElement(Disclosure, { look: "site", summary: "More", children: "" }));
    expect(markup).not.toContain("<svg");
  });
});

function Orders({ lines }: { readonly lines: readonly string[] }) {
  const opened = useOpened();
  return createElement(
    Table,
    null,
    ["PO-117", "PO-118"].map((name) =>
      createElement(ExpandRows, {
        key: name,
        ...opened(name),
        name,
        cells: createElement("td", null, "Rs. 84,000"),
        children: lines.map((line) =>
          createElement(ExpandedRow, { key: line, head: line, cells: createElement("td") }),
        ),
      }),
    ),
  );
}

function PhoneOrders({ lines }: { readonly lines: readonly string[] }) {
  const opened = useOpened();
  return createElement(ListRows, {
    label: "Orders",
    children: createElement(ExpandListRow, {
      ...opened("PO-117"),
      title: "PO-117",
      meta: "2 lines",
      label: "PO-117",
      children: lines.map((line) => createElement(ListRow, { key: line, title: line })),
    }),
  });
}

describe.each([
  ["a table's row", Orders],
  ["a phone's row", PhoneOrders],
])("%s that unfolds", (_name, List) => {
  it("says whether it is open, and keeps what is beneath out of the page while folded", () => {
    draw(createElement(List, { lines: ["Tape strips"] }));
    expect(button("PO-117").getAttribute("aria-expanded")).toBe("false");
    expect(page.textContent).not.toContain("Tape strips");
    press("PO-117");
    expect(button("PO-117").getAttribute("aria-expanded")).toBe("true");
    expect(page.textContent).toContain("Tape strips");
    press("PO-117");
    expect(button("PO-117").getAttribute("aria-expanded")).toBe("false");
    expect(page.textContent).not.toContain("Tape strips");
  });

  it("opens with nothing in it without a word or a button more", () => {
    draw(createElement(List, { lines: [] }));
    const before = page.textContent;
    press("PO-117");
    expect(button("PO-117").getAttribute("aria-expanded")).toBe("true");
    expect(page.textContent).toBe(before);
  });
});

describe("rows that unfold side by side", () => {
  it("open one at a time by their own button, the others left as they were", () => {
    draw(createElement(Orders, { lines: ["Tape strips"] }));
    press("PO-118");
    expect(button("PO-117").getAttribute("aria-expanded")).toBe("false");
    expect(button("PO-118").getAttribute("aria-expanded")).toBe("true");
  });
});

describe("the site's folds, drawn on a page with no script", () => {
  const drawn = (what: ReactNode) => {
    page.innerHTML = renderToStaticMarkup(what);
    const [fold, summary] = [page.querySelector("details"), page.querySelector("summary")];
    if (fold === null || summary === null) throw new Error("no fold drawn");
    return { fold, summary };
  };

  it("hand the details element its own attributes, in every look", () => {
    for (const look of ["box", "site", "ruled", "link", "icon"] as const) {
      const { fold } = drawn(
        createElement(Disclosure, { look, name: "faq", open: true, summary: "How long?" }, "A year."),
      );
      expect([fold.getAttribute("name"), fold.open], look).toEqual(["faq", true]);
    }
  });

  it("open what lies under the header by a link that says it is the page shown", () => {
    const { fold, summary } = drawn(
      createElement(
        Disclosure,
        { look: "link", summary: "Hair patches", current: "page" },
        createElement("p", {}, "Four"),
      ),
    );
    expect([fold.open, summary.textContent, summary.getAttribute("aria-current")]).toEqual([
      false,
      "Hair patches",
      "page",
    ]);
    expect(fold.lastElementChild?.textContent).toBe("Four");
  });

  it("open it by an icon that has a name", () => {
    const { summary } = drawn(
      createElement(Disclosure, { look: "icon", summary: createElement("svg"), label: "Menu" }),
    );
    expect([summary.getAttribute("aria-label"), summary.textContent]).toEqual(["Menu", ""]);
  });
});
