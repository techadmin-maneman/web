// The console's search with its results beneath (packages/ui/SearchMenu.tsx): what a screen reader is told, what the
// keyboard does, and what it says when nothing is found.

import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SearchMenu } from "../../packages/ui/SearchMenu.tsx";
import { states } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const css = (name: string) => readFileSync(`packages/ui/${name}`, "utf8");

describe("a search with its results beneath", () => {
  let page: HTMLDivElement;
  let root: Root;
  let opened: string[] = [];

  const draw = (
    value: string,
    groups: Parameters<typeof SearchMenu>[0]["groups"],
    open?: boolean,
    state?: "settled" | "finding" | "failed",
  ) => {
    act(() => {
      root.render(
        createElement(SearchMenu, {
          label: "Page, technician or client",
          value,
          onChange: () => undefined,
          groups,
          none: "Nothing matches.",
          keyHint: "/",
          open,
          ...(state === undefined ? {} : { state }),
        }),
      );
    });
  };
  const result = (name: string) => ({
    key: name,
    label: name,
    onChoose: () => {
      opened.push(name);
    },
  });

  beforeEach(() => {
    openDialogsAsJsdomCan();
    opened = [];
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

  const box = () => page.querySelector<HTMLInputElement>('[role="combobox"]');
  const key = (name: string) => {
    act(() => {
      box()?.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
    });
  };

  it("is a combobox named by its label, its panel shut until it takes the keyboard", () => {
    draw("ro", [{ key: "clients", name: "Clients", results: [result("Rohit")] }]);
    expect(box()?.getAttribute("aria-label") ?? page.querySelector("label")?.textContent).toContain("Page");
    expect(box()?.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      box()?.focus();
    });
    expect(box()?.getAttribute("aria-expanded")).toBe("true");
    expect(page.querySelector('[role="listbox"]')?.textContent).toBe("ClientsRohit");
  });

  const marked = () => document.getElementById(box()?.getAttribute("aria-activedescendant") ?? "")?.textContent;
  const said = () => page.querySelector('[role="status"]')?.textContent;

  it("marks none of a list nobody has typed at, and Enter opens none of it", () => {
    draw("", [{ key: "clients", name: "Clients", results: [result("Rohit")] }]);
    act(() => {
      box()?.focus();
    });
    expect(marked()).toBeUndefined();
    key("Enter");
    expect(opened).toEqual([]);
  });

  it("marks the row the mouse is over, so Enter opens the one that looks chosen", () => {
    draw("a", [{ key: "clients", name: "Clients", results: [result("Arif"), result("Arjun")] }]);
    act(() => {
      box()?.focus();
    });
    expect(marked()).toBe("Arif");
    const over = new MouseEvent("pointermove", { bubbles: true });
    Object.defineProperty(over, "pointerType", { value: "mouse" });
    act(() => {
      [...page.querySelectorAll('[role="option"]')].at(1)?.dispatchEvent(over);
    });
    expect(marked()).toBe("Arjun");
    expect(css("search-menu.module.css")).not.toContain(".option:hover");
    key("Enter");
    expect(opened).toEqual(["Arjun"]);
  });

  it("says nothing was found only once it is answered, and says when it could not ask", () => {
    const magnifier = () => page.querySelectorAll("svg").length;
    draw("zz", [], true, "finding");
    expect(said()).toBe(states.loading);
    expect(magnifier()).toBe(0);
    draw("zz", [], true, "settled");
    expect(said()).toBe("Nothing matches.");
    expect(magnifier()).toBe(1);
    draw("re", [{ key: "pages", results: [result("Reports")] }], true, "failed");
    expect(said()).toBe(states.failed);
    expect(page.querySelectorAll('[role="option"]')).toHaveLength(1);
  });

  it("draws the letters that match heavier in a result's name", () => {
    draw("po", [{ key: "pages", results: [result("Reports")] }], true);
    expect(page.querySelector('[role="option"] span span')?.textContent).toBe("po");
  });

  it("moves through the results with the arrow keys and opens the one moved to with Enter", () => {
    draw("r", [
      { key: "clients", name: "Clients", results: [result("Rohit"), result("Ravi")] },
      { key: "pages", results: [result("Reports")] },
    ]);
    act(() => {
      box()?.focus();
    });
    expect(marked()).toBe("Rohit");
    key("ArrowDown");
    expect(marked()).toBe("Ravi");
    key("Enter");
    expect(opened).toEqual(["Ravi"]);
  });

  it("opens the first with Enter when none is moved to, and once shut by Escape shows it again first", () => {
    draw("r", [{ key: "clients", name: "Clients", results: [result("Rohit")] }]);
    act(() => {
      box()?.focus();
    });
    key("Escape");
    expect(box()?.getAttribute("aria-expanded")).toBe("false");
    expect(marked()).toBeUndefined();
    key("Enter");
    expect(opened).toEqual([]);
    expect(marked()).toBe("Rohit");
    key("Enter");
    expect(opened).toEqual(["Rohit"]);
  });

  it("says so when the words find nothing, and draws no heading for a group without a name", () => {
    draw("zz", [{ key: "pages", results: [] }]);
    act(() => {
      box()?.focus();
    });
    expect(page.textContent).toContain("Nothing matches.");
    draw("re", [{ key: "pages", results: [result("Reports")] }]);
    expect(page.querySelector('[role="group"]')?.hasAttribute("aria-labelledby")).toBe(false);
  });

  // A phone's search sheet drew an empty bordered panel under the box before anything was typed.
  it("on a phone's sheet, draws no panel until there are words in the box", () => {
    draw("", [{ key: "pages", results: [] }], true);
    expect(box()?.getAttribute("aria-expanded")).toBe("false");
    expect(page.querySelector('[role="listbox"]')).toBeNull();
    draw("zz", [{ key: "pages", results: [] }], true);
    expect(box()?.getAttribute("aria-expanded")).toBe("true");
    expect(page.textContent).toContain("Nothing matches.");
  });
});
