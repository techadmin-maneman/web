// The console's parts for a phone and its pickers (packages/ui): the navigation's groups, the tab bar at a phone's
// foot, a list's row in place of a table's, with a time before it and an action beside it, the rule a pressing row
// carries, a row that opens a drawer, a filter's count and its chosen fill, a picker's choices, a drawer's actions pinned at its foot, and
// the search with its results beneath. What a screen reader is told is held here.

import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { Initials } from "../../packages/ui/Initials.tsx";
import { PickList } from "../../packages/ui/PickList.tsx";
import { ListRow, ListRows } from "../../packages/ui/ListRow.tsx";
import { Popover, PopoverChoice, PopoverHeading } from "../../packages/ui/Popover.tsx";
import { SearchMenu } from "../../packages/ui/SearchMenu.tsx";
import { NavGroup, NavItem, SideNav } from "../../packages/ui/SideNav.tsx";
import { TabBar, TabBarItem } from "../../packages/ui/TabBar.tsx";
import { CellDetail, RowOpener, rowRule } from "../../packages/ui/Table.tsx";
import { ToggleButton } from "../../packages/ui/ToggleButton.tsx";
import { states, tables } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { ARROW_OUT, GLYPHS } from "../../packages/brand/icons.ts";
import { NEW_TAB } from "../../packages/ui/words.ts";

const css = (name: string) => readFileSync(`packages/ui/${name}`, "utf8");
const classOf = (markup: string) => /class="([^"]*)"/.exec(markup)?.[1] ?? "";

describe("the navigation's groups", () => {
  const markup = renderToStaticMarkup(
    createElement(SideNav, {
      label: "Console",
      children: createElement(NavGroup, {
        label: "Group",
        children: createElement(NavItem, { to: "/tasks", icon: "M0 0", name: "Tasks", current: true }),
      }),
    }),
  );

  it("name their entries by the group's name", () => {
    const id = /<span[^>]* id="([^"]+)">Group<\/span>/.exec(markup)?.[1];
    expect(id).toBeDefined();
    expect(markup).toMatch(new RegExp(`<ul class="[^"]*" aria-labelledby="${id ?? ""}"><li>`));
  });

  it("fold the group's name away with the entries' names", () => {
    expect(css("side-nav.module.css")).toMatch(/\[data-folded="true"\] \.groupLabel/);
  });
});

describe("the tab bar", () => {
  const bar = renderToStaticMarkup(
    createElement(TabBar, {
      label: "Console",
      children: [
        createElement(TabBarItem, {
          key: "tasks",
          to: "/tasks",
          icon: "M0 0",
          name: "Tasks",
          current: true,
          count: 8,
          urgent: true,
          label: "Tasks, 8 waiting, some overdue",
        }),
        createElement(TabBarItem, {
          key: "today",
          to: "/today",
          icon: "M0 0",
          name: "Today",
          current: false,
          count: 0,
        }),
        createElement(TabBarItem, { key: "more", to: "/more", icon: "M0 0", name: "More", current: false, count: 3 }),
      ],
    }),
  );

  it("is a named navigation, the open tab marked", () => {
    expect(bar).toMatch(/^<nav[^>]* aria-label="Console"/);
    expect(bar).toMatch(/href="\/tasks" aria-current="page" aria-label="Tasks, 8 waiting, some overdue"/);
    expect(bar).not.toMatch(/href="\/today" aria-current/);
  });

  it("shows how many wait, and nothing where none do, in another look where some are overdue", () => {
    const counts = [...bar.matchAll(/<span class="([^"]*)">(\d+)<\/span>/g)].map((match) => [match[1], match[2]]);
    expect(counts.map(([, count]) => count)).toEqual(["8", "3"]);
    expect(counts[0]?.[0]).not.toBe(counts[1]?.[0]);
  });

  it("gives every tab a finger's height and keeps clear of the home indicator", () => {
    expect(css("tab-bar.module.css")).toMatch(/\.tab \{[^}]*min-height: var\(--tap\)/);
    expect(css("tab-bar.module.css")).toMatch(/padding-bottom: env\(safe-area-inset-bottom\)/);
  });
});

describe("a list's row", () => {
  const row = (props: Partial<Parameters<typeof ListRow>[0]>) =>
    renderToStaticMarkup(createElement(ListRow, { title: "Address to confirm", meta: "Kunal Shah", ...props }));

  it("opens a page as a link, or something in place as a button, or is words alone", () => {
    expect(row({ to: "/tasks" })).toMatch(/^<li><a [^>]*href="\/tasks"/);
    expect(row({ onClick: () => undefined })).toMatch(/^<li><button type="button"/);
    expect(row({})).toMatch(/^<li><div /);
  });

  it("opens a page elsewhere in a new tab, or downloads a file in place", () => {
    expect(row({ href: "https://wa.me/1" })).toMatch(/^<li><a [^>]*target="_blank" rel="noopener"/);
    const download = row({ href: "/api/me/export.html", download: true });
    expect(download).toMatch(/^<li><a [^>]*href="\/api\/me\/export.html" download=""/);
    expect(download).not.toContain("target=");
  });

  it("draws one arrow for what a press does: a chevron here, an arrow out for another site, none for words alone", () => {
    const arrows = (markup: string) => [...markup.matchAll(/<path d="([^"]+)"/g)].map(([, d]) => d);
    expect(arrows(row({ to: "/tasks" }))).toEqual([GLYPHS.chevron]);
    expect(arrows(row({ onClick: () => undefined }))).toEqual([GLYPHS.chevron]);
    expect(arrows(row({ onClick: () => undefined, opened: false }))).toEqual([GLYPHS.chevron]);
    expect(arrows(row({ to: "/tasks", chevron: false }))).toEqual([]);
    expect(arrows(row({}))).toEqual([]);
    const elsewhere = row({ href: "https://wa.me/1", chevron: true });
    expect(arrows(elsewhere)).toEqual([ARROW_OUT]);
    expect(elsewhere).toContain(NEW_TAB);
    // A document's PDF, which the row's own call opens in a tab.
    expect(arrows(row({ onClick: () => undefined, leaves: true }))).toEqual([ARROW_OUT]);
  });

  it("starts with its arrow where it unfolds, and ends with it where it opens", () => {
    const arrowFirst = (markup: string) => markup.indexOf("<svg") < markup.indexOf("Address to confirm");
    expect(arrowFirst(row({ onClick: () => undefined, opened: true }))).toBe(true);
    expect(arrowFirst(row({ onClick: () => undefined }))).toBe(false);
  });

  it("sets an amount at its end larger than a day or a state", () => {
    const looks = (props: Partial<Parameters<typeof ListRow>[0]>) => /<span class="([^"]+)">Rs/.exec(row(props))?.[1];
    expect(looks({ end: "Rs. 2,000", endTone: "plain" })).not.toBe(
      looks({ end: "Rs. 2,000", endTone: "plain", endFigure: false }),
    );
    expect(looks({ end: "Rs. 2,000", endFigure: true })).not.toBe(looks({ end: "Rs. 2,000" }));
  });

  it("is bars while what it lists is on its way: unread, and nothing to press", () => {
    const waiting = row({ waiting: true, onClick: () => undefined });
    expect(waiting).toMatch(/^<li aria-hidden="true">/);
    expect(waiting).not.toMatch(/<button|<a |Address to confirm/);
  });

  it("says a link's row is the current one, as a button's", () => {
    expect(row({ to: "/tasks", current: true })).toContain('aria-current="true"');
    expect(row({ onClick: () => undefined, current: true })).toContain('aria-current="true"');
  });

  it("reads as what it is, who it is about, and its one figure", () => {
    const markup = row({ end: "Today", onClick: () => undefined });
    expect(
      markup
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    ).toBe("Address to confirm Kunal Shah Today");
  });

  it("carries a rule in its tone, and none where nothing presses", () => {
    const none = classOf(row({}).replace(/^<li>/, ""));
    const late = classOf(row({ rule: "warning" }).replace(/^<li>/, ""));
    const today = classOf(row({ rule: "attention" }).replace(/^<li>/, ""));
    expect(late.split(" ")).toHaveLength(none.split(" ").length + 1);
    expect(late).not.toBe(today);
  });

  it("leads with a time in a column of its own, before what it is", () => {
    const markup = row({ lead: "11:30 am", end: "Late" });
    expect(markup.indexOf("11:30 am")).toBeLessThan(markup.indexOf("Address to confirm"));
    expect(markup).toMatch(/<span class="[^"]+">11:30 am<\/span>/);
  });

  it("draws a person's initials before the words, unread, and says which row is open beside the list", () => {
    const markup = row({
      mark: createElement(Initials, { name: "Kunal Shah", small: true }),
      onClick: () => undefined,
      current: true,
    });
    expect(markup).toMatch(/<button type="button" class="[^"]+" aria-current="true">/);
    expect(markup.indexOf(">KS<")).toBeLessThan(markup.indexOf("Address to confirm"));
    expect(row({ onClick: () => undefined })).not.toContain("aria-current");
  });

  it("sets its one action beside the row, outside what pressing the row opens", () => {
    const markup = row({ to: "/clients/1", action: createElement("button", { type: "button" }, "Assign") });
    expect(markup).toMatch(/^<li class="[^"]+"><a [^>]*href="\/clients\/1"[^>]*>.*<\/a><span class="[^"]+"><button/);
    expect(row({ to: "/clients/1" })).toMatch(/^<li><a /);
  });

  it("lists its rows under one name", () => {
    expect(
      renderToStaticMarkup(
        createElement(ListRows, {
          label: "Tasks",
          children: createElement(ListRow, { title: "Address to confirm" }),
        }),
      ),
    ).toMatch(/^<ul class="[^"]*" aria-label="Tasks"><li>/);
  });
});

describe("a table row's rule", () => {
  it("is a class of its own for each tone, and none without one", () => {
    expect(rowRule(undefined)).toBeUndefined();
    const rules = new Set([rowRule("attention"), rowRule("warning"), rowRule("error")]);
    expect(rules.size).toBe(3);
    expect(css("table.module.css")).toMatch(/box-shadow: inset var\(--rule-strong\) 0 0 0 var\(--rule\)/);
  });
});

describe("a picker", () => {
  let page: HTMLDivElement;
  let root: Root;
  let picked = "";

  beforeEach(() => {
    picked = "";
    page = document.createElement("div");
    document.body.append(page);
    root = createRoot(page);
    act(() => {
      root.render(
        createElement(Popover, {
          look: "field",
          label: "City: Gurgaon",
          button: "Gurgaon",
          children: (close: () => void) => [
            createElement(PopoverHeading, { key: "heading", children: "Stores" }),
            ...["Gurgaon", "Mumbai"].map((city) =>
              createElement(PopoverChoice, {
                key: city,
                chosen: city === "Gurgaon",
                detail: city === "Mumbai" ? "1 low" : undefined,
                detailTone: "warning",
                onClick: () => {
                  picked = city;
                  close();
                },
                children: city,
              }),
            ),
          ],
        }),
      );
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    page.remove();
  });

  const trigger = () => page.querySelector<HTMLButtonElement>('button[aria-label="City: Gurgaon"]');
  const choice = (city: string) =>
    [...page.querySelectorAll<HTMLButtonElement>("button:not([aria-label])")].find((button) =>
      button.textContent.startsWith(city),
    );

  it("shows what is chosen in its box, and its name holds those words", () => {
    expect(trigger()?.textContent).toBe("Gurgaon");
    expect(trigger()?.getAttribute("aria-label")).toContain(trigger()?.textContent);
  });

  it("marks the chosen one alone, under its heading, with a figure beside another", () => {
    act(() => {
      trigger()?.click();
    });
    expect(page.textContent).toContain("Stores");
    expect(choice("Gurgaon")?.getAttribute("aria-current")).toBe("true");
    expect(choice("Mumbai")?.hasAttribute("aria-current")).toBe(false);
    expect(choice("Mumbai")?.textContent).toBe("Mumbai1 low");
  });

  it("takes a choice and shuts", () => {
    act(() => {
      trigger()?.click();
    });
    act(() => {
      choice("Mumbai")?.click();
    });
    expect(picked).toBe("Mumbai");
    expect(choice("Mumbai")).toBeUndefined();
  });
});

describe("the keyboard in a menu", () => {
  let page: HTMLElement;
  let root: Root;
  const names = ["Delhi", "Gurgaon", "Mumbai", "Mysuru"];

  const menu = (more?: ReactNode, chosen?: string) => {
    act(() => {
      root.render(
        createElement(Popover, {
          label: "City",
          button: "City",
          children: (close: () => void) => [
            ...names.map((name) =>
              createElement(PopoverChoice, { key: name, chosen: name === chosen, onClick: close, children: name }),
            ),
            createElement("div", { key: "more" }, more),
          ],
        }),
      );
    });
  };
  const on = () => document.activeElement?.textContent ?? "";
  const key = (name: string) => {
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
      );
    });
  };
  const open = () => {
    page.querySelector("button")?.focus();
    key("ArrowDown");
  };

  beforeEach(() => {
    openDialogsAsJsdomCan();
    // jsdom hides what has the attribute and cannot show it: a part shown is one without it.
    Reflect.set(HTMLElement.prototype, "showPopover", function (this: HTMLElement) {
      this.removeAttribute("popover");
    });
    page = document.createElement("div");
    document.body.append(page);
    root = createRoot(page);
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    page.remove();
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  });

  it("opens on the first item, or the one chosen", () => {
    menu();
    open();
    expect(on()).toBe("Delhi");
    key("Escape");
    expect(on()).toBe("City");
    menu(undefined, "Mumbai");
    open();
    expect(on()).toBe("Mumbai");
  });

  it("takes the down arrow on its button once the mouse has opened it", () => {
    menu();
    const button = page.querySelector("button");
    button?.focus();
    act(() => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(on()).toBe("City");
    key("ArrowDown");
    expect(on()).toBe("Delhi");
  });

  it.each(["busy", "settling"])("opens by neither a press nor the down arrow while its button is %s", (waits) => {
    act(() => {
      root.render(createElement(Popover, { label: "City", button: "City", [waits]: true, children: () => "Delhi" }));
    });
    open();
    page.querySelector("button")?.click();
    expect(page.querySelector("button")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("moves along the items by the arrows, Home and End, and to the next that starts with a letter", () => {
    menu();
    open();
    const went = ["ArrowDown", "End", "ArrowDown", "ArrowUp", "Home", "m", "m", "m"].map((name) => {
      key(name);
      return on();
    });
    expect(went).toEqual(["Gurgaon", "Mysuru", "Delhi", "Mysuru", "Delhi", "Mumbai", "Mysuru", "Mumbai"]);
  });

  it("closes on Tab, which goes on from the button", () => {
    menu();
    open();
    key("Tab");
    expect(on()).toBe("City");
    expect(page.querySelectorAll("button:not([data-leaving] *)")).toHaveLength(1);
  });

  it("closes on Tab from a long list's box too, though it is a control", () => {
    act(() => {
      root.render(
        createElement(Popover, {
          label: "City",
          button: "City",
          children: (close: () => void) =>
            createElement(PickList, {
              label: "City",
              items: Array.from({ length: 11 }, (_, at) => ({ key: String(at), label: `City ${String(at)}` })),
              onChoose: () => undefined,
              onClose: close,
            }),
        }),
      );
    });
    open();
    expect(document.activeElement?.getAttribute("role")).toBe("combobox");
    key("Tab");
    expect(on()).toBe("City");
    expect(page.querySelector('[role="combobox"]:not([data-leaving] *)')).toBeNull();
  });

  it("keeps Tab going round one that holds controls of its own, and leaves the arrows to them", () => {
    menu(createElement("button", { type: "button" }, "Dark"));
    open();
    key("ArrowDown");
    expect(on()).toBe("Delhi");
    [...page.querySelectorAll("button")].at(-1)?.focus();
    key("Tab");
    expect(on()).toBe("Delhi");
  });
});

describe("a long list to choose one from", () => {
  let page: HTMLElement;
  let root: Root;
  let went: string[] = [];

  const FEW = ["Arif Khan", "Bharat Sen", "Arjun Pillai"];
  const MANY = [...FEW, ...Array.from({ length: 9 }, (_, at) => `Someone ${String(at)}`)];

  const list = (names: readonly string[], chosen?: string) => {
    act(() => {
      root.render(
        createElement(PickList, {
          label: "Assign to",
          items: names.map((name) => ({
            key: name,
            label: name,
            person: name,
            ...(chosen === undefined ? {} : { chosen: name === chosen }),
          })),
          onChoose: (key) => went.push(key),
          onClose: () => went.push("closed"),
        }),
      );
    });
  };
  const box = () => page.querySelector<HTMLInputElement>('[role="combobox"]');
  const rows = () => [...page.querySelectorAll<HTMLElement>('[role="option"]')];
  const names = () => rows().map((row) => row.lastElementChild?.textContent);
  /** The row the box or the list names as the one marked. */
  const marked = () => {
    const id = document.activeElement?.getAttribute("aria-activedescendant") ?? "";
    return document.getElementById(id)?.lastElementChild?.textContent;
  };
  const key = (name: string) => {
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
      );
    });
  };
  const type = (words: string) => {
    act(() => {
      const at = box();
      if (at === null) throw new Error("no box to type in");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(at, words);
      at.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  beforeEach(() => {
    openDialogsAsJsdomCan();
    went = [];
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

  it("narrows as it is typed in, the letters that match heavier, and says when nothing does", () => {
    list(MANY);
    expect(document.activeElement).toBe(box());
    expect(box()?.getAttribute("aria-label")).toBe(tables.search);
    type("AR");
    expect(names()).toEqual(["Arif Khan", "Bharat Sen", "Arjun Pillai"]);
    expect(rows().map((row) => row.lastElementChild?.querySelector("span")?.textContent)).toEqual(["Ar", "ar", "Ar"]);
    expect(marked()).toBe("Arif Khan");
    type("zz");
    expect(names()).toEqual([]);
    expect(page.querySelector('[role="status"]')?.textContent).toBe(tables.none);
    key("Enter");
    expect(went).toEqual([]);
  });

  it("marks a row by the arrows and takes the one marked, closing first", () => {
    list(MANY);
    key("ArrowDown");
    key("ArrowDown");
    key("ArrowUp");
    expect(marked()).toBe("Bharat Sen");
    key("Enter");
    expect(went).toEqual(["closed", "Bharat Sen"]);
  });

  it("closes on Escape and takes nothing", () => {
    list(MANY);
    key("Escape");
    expect(went).toEqual(["closed"]);
  });

  it("draws no box for ten or fewer: the list has the keyboard, on the one chosen", () => {
    list(FEW, "Bharat Sen");
    expect(box()).toBeNull();
    expect(document.activeElement?.getAttribute("role")).toBe("listbox");
    expect(marked()).toBe("Bharat Sen");
    expect(rows().map((row) => row.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    key("ArrowDown");
    key("ArrowDown");
    expect(marked()).toBe("Arif Khan");
  });

  it("goes to either end of ten or fewer by Home and End, and by a letter to the next that starts with it", () => {
    list(FEW, "Bharat Sen");
    const at = ["Home", "End", "Home", "a", "a", "b", "z"].map((name) => {
      key(name);
      return marked();
    });
    expect(at).toEqual([
      "Arif Khan",
      "Arjun Pillai",
      "Arif Khan",
      "Arjun Pillai",
      "Arif Khan",
      "Bharat Sen",
      "Bharat Sen",
    ]);
    key("Enter");
    expect(went).toEqual(["closed", "Bharat Sen"]);
  });

  it("takes the one marked by Space, where there is no box to type one in", () => {
    list(FEW, "Bharat Sen");
    key(" ");
    expect(went).toEqual(["closed", "Bharat Sen"]);
  });
});

describe("a drawer's foot", () => {
  /** The drawer as it is drawn, in the page's body and not where its caller stands. */
  const drawer = (onSubmit?: () => void): string => {
    openDialogsAsJsdomCan();
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const at = document.createElement("div");
    const root = createRoot(at);
    act(() => {
      root.render(
        createElement(Drawer, {
          title: "Task",
          onClose: () => undefined,
          onSubmit,
          foot: createElement("button", { type: "submit" }, "Take it"),
          children: createElement("p", null, "Facts"),
        }),
      );
    });
    const drawn = document.querySelector("body > dialog")?.outerHTML ?? "";
    act(() => {
      root.unmount();
    });
    return drawn;
  };

  it("holds the actions after the body, inside the drawer's form where it is one", () => {
    const ordered = /<p>Facts<\/p><\/div><div[^>]*><div[^>]*><button[^>]*>Take it/;
    expect(drawer(() => undefined)).toMatch(ordered);
    expect(drawer(() => undefined)).toMatch(/<form.*Take it.*<\/form>/);
    expect(drawer()).toMatch(ordered);
    expect(drawer()).not.toContain("<form");
  });

  it("stays in view as the body alone scrolls, and on a phone rises from the foot with the page in sight above", () => {
    expect(css("drawer.module.css")).toMatch(/\.body \{[^}]*overflow-y: auto/);
    expect(css("drawer.module.css")).toMatch(/\.foot \{[^}]*flex-shrink: 0/);
    expect(css("drawer.module.css")).toMatch(
      /max-width: 600px\)[\s\S]*\.drawer \{[^}]*translateY\(100%\)[^}]*inset: auto 0 0;[^}]*max-height: calc\(100% - var\(--sp-24\)\)/,
    );
  });
});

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

describe("a table row that opens a drawer", () => {
  const opener = () =>
    renderToStaticMarkup(
      createElement(RowOpener, { onOpen: () => undefined, meta: "Kunal Shah · 2 days left", children: "Address" }),
    );

  it("is a button that says it opens a dialog, what it is over its line of detail", () => {
    expect(opener()).toMatch(
      /^<button type="button" class="[^"]+" aria-haspopup="dialog"><span class="[^"]+">Address<\/span><span class="[^"]+">Kunal Shah · 2 days left<\/span><\/button>$/,
    );
  });

  it("lends its line of detail to any cell, beneath the cell's value, looking the same", () => {
    const detail = renderToStaticMarkup(createElement(CellDetail, { children: "Draft" }));
    const meta = /<span class="([^"]+)">Kunal Shah/.exec(opener())?.[1];
    expect(detail).toBe(`<span class="${meta ?? "none"}">Draft</span>`);
  });

  it("reaches over the whole row from its head, as a row's name does", () => {
    expect(css("table.module.css")).toMatch(
      /\.table tbody th\[scope="row"\] :is\(a, button\):first-of-type:not\(dialog \*\)::after \{\s+position: absolute;\s+inset: 0;/,
    );
  });
});

describe("a filter's count", () => {
  it("follows its words, and is read with them", () => {
    const markup = renderToStaticMarkup(
      createElement(ToggleButton, { pressed: true, asRadio: true, count: 12, children: "Overdue" }),
    );
    expect(markup).toMatch(
      /^<button role="radio" aria-checked="true" type="button" class="[^"]+">Overdue<span class="[^"]+">12<\/span><\/button>$/,
    );
    expect(renderToStaticMarkup(createElement(ToggleButton, { pressed: false, children: "All" }))).not.toContain(
      "<span",
    );
  });

  it("fills the chosen one in ink where asked, and only where asked", () => {
    const edged = classOf(renderToStaticMarkup(createElement(ToggleButton, { pressed: true, children: "All" })));
    const filled = classOf(
      renderToStaticMarkup(createElement(ToggleButton, { pressed: true, filled: true, children: "All" })),
    );
    expect(filled.split(" ")).toHaveLength(edged.split(" ").length + 1);
    expect(css("toggle-button.module.css")).toMatch(
      /\.filled:is\(\[aria-pressed="true"\], \[aria-checked="true"\]\) \{[^}]*background: var\(--ui-strong\)/,
    );
  });
});
