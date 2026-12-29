// The foot of a long list (packages/ui/TableTools.tsx's TableEnd): Show more brings the next rows and keeps the
// keyboard, what is then shown is read out and never drawn, and a second read of the rows leaves the list as long as it
// was. And its filters: how many match is read out once the typing settles, and Clear gives the keyboard to the search.
// Every row is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Narrowing, TableEnd } from "../../packages/ui/TableTools.tsx";
import { useTableView, type Column } from "../../packages/ui/useTableView.ts";
import { hiddenLook } from "../../packages/ui/VisuallyHidden.tsx";
import { LIST_TOOLS, tables } from "../../packages/ui/words.ts";
import { plainSpaces } from "../../packages/web-kit/kept-whole.ts";

const COLUMNS: readonly Column<number>[] = [{ label: "Number" }];
const some = (count: number) => Array.from({ length: count }, (_, at) => at);

function List({ rows }: { rows: readonly number[] }) {
  const view = useTableView(rows, COLUMNS, { page: 2 });
  return createElement(
    "div",
    null,
    createElement(
      "ul",
      null,
      view.shown.map((row) => createElement("li", { key: row }, row)),
    ),
    createElement(TableEnd<number>, { view }),
  );
}

let page: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const draw = (count: number) => {
  act(() => {
    root.render(createElement(List, { rows: some(count) }));
  });
};
const button = (words: string) => [...page.querySelectorAll("button")].find((each) => each.textContent === words);
const shown = () => page.querySelectorAll("li").length;
const line = () => page.querySelector<HTMLElement>('[role="status"]');
const more = () => {
  act(() => {
    button(tables.more)?.focus();
    button(tables.more)?.click();
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

describe("Show more", () => {
  it("brings the next rows and keeps the keyboard, what is shown read out and not drawn", () => {
    draw(5);
    expect(line()?.textContent).toBe("");
    more();
    expect(shown()).toBe(4);
    expect(document.activeElement).toBe(button(tables.more));
    expect(line()?.textContent).toBe(LIST_TOOLS.pages.range(1, 4, 5));
    expect(line()?.className).toBe(hiddenLook);
  });

  it("goes once every row is shown, the keyboard on the line that says so", () => {
    draw(3);
    more();
    expect(shown()).toBe(3);
    expect(button(tables.more)).toBeUndefined();
    expect(line()?.textContent).toBe(LIST_TOOLS.pages.range(1, 3, 3));
    expect(document.activeElement).toBe(line());
  });

  it("leaves the list as long as it was when its rows are read again", () => {
    draw(7);
    more();
    draw(8);
    expect(shown()).toBe(4);
  });

  it("is not there where every row is shown from the start", () => {
    draw(2);
    expect(page.querySelector("button, p")).toBeNull();
  });
});

describe("the pages of a list the API pages", () => {
  it("says what is shown, and switches off the way there is none", () => {
    const next = vi.fn();
    act(() => {
      root.render(createElement(TableEnd, { foot: { from: 1, to: 50, total: 312, onNext: next } }));
    });
    expect(plainSpaces(page.textContent)).toContain(LIST_TOOLS.pages.range(1, 50, 312));
    expect(button(LIST_TOOLS.pages.previous)?.disabled).toBe(true);
    button(LIST_TOOLS.pages.next)?.click();
    expect(next).toHaveBeenCalledTimes(1);
  });
});

function Found() {
  const view = useTableView(some(12), COLUMNS, { search: (row) => `Row ${String(row)}` });
  return createElement(Narrowing<number>, { view, label: "Rows" });
}

describe("a list's filters", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("read out how many match half a second after the last key, and give the keyboard to the search at Clear", () => {
    vi.useFakeTimers();
    act(() => {
      root.render(createElement(Found));
    });
    const search = page.querySelector<HTMLInputElement>("input[type=search]");
    const type = (words: string) => {
      act(() => {
        if (search !== null) Reflect.set(HTMLInputElement.prototype, "value", words, search);
        search?.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const wait = (time: number) => {
      act(() => {
        vi.advanceTimersByTime(time);
      });
    };
    type("Row 1");
    wait(400);
    type("Row 11");
    wait(400);
    expect(line()?.textContent).toBe("");
    wait(100);
    expect(line()?.textContent).toBe(tables.count(1, 12));
    act(() => {
      button(tables.clear)?.click();
    });
    expect(document.activeElement).toBe(search);
    expect(search?.value).toBe("");
  });
});
