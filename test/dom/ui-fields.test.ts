// The apps' fields (packages/ui/Field.tsx): a label, the control, and beneath
// it a hint and, when it is wrong, what is wrong. The three are tied together
// for a screen reader, which every field wired by hand before, each its own
// way, and most without saying which part was the hint and which the error.

import { readFileSync } from "node:fs";
import { act, createElement, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Checkbox,
  type Choice,
  ChoiceOptions,
  Field,
  NumberInput,
  Radio,
  Select,
  TextArea,
  TextInput,
} from "../../packages/ui/Field.tsx";
import { caretIn, MobileInput } from "../../packages/ui/MobileInput.tsx";
import { RadioWithFields } from "../../packages/ui/RadioWithFields.tsx";
import { SearchInput } from "../../packages/ui/SearchInput.tsx";
import { ListRow } from "../../packages/ui/ListRow.tsx";
import { Switch } from "../../packages/ui/Switch.tsx";
import { charactersLeft } from "../../packages/ui/words.ts";

const field = (props: { hint?: string; error?: string | null }) =>
  renderToStaticMarkup(
    createElement(Field, {
      label: "Reason",
      ...props,
      children: (control) => createElement(TextArea, { ...control, value: "", onChange: () => undefined }),
    }),
  );

const attribute = (markup: string, element: string, name: string) =>
  new RegExp(`<${element}[^>]* ${name}="([^"]*)"`).exec(markup)?.[1];

describe("a field", () => {
  it("names its control with its label", () => {
    const markup = field({});
    expect(attribute(markup, "label", "for")).toBe(attribute(markup, "textarea", "id"));
  });

  it("describes its control with its hint", () => {
    const markup = field({ hint: "Kept with the decision." });
    const hintId = attribute(markup, "p", "id");
    expect(attribute(markup, "textarea", "aria-describedby")).toBe(hintId);
    expect(markup).not.toContain("aria-invalid");
  });

  it("says what is wrong in the hint's place, and marks the control wrong", () => {
    const markup = field({ hint: "Kept with the decision.", error: "Give a reason." });
    const ids = [...markup.matchAll(/<p[^>]* id="([^"]*)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(1);
    expect(markup).not.toContain("Kept with the decision.");
    expect(attribute(markup, "textarea", "aria-describedby")).toBe(ids[0]);
    expect(attribute(markup, "textarea", "aria-invalid")).toBe("true");
  });

  it("says an error as it comes, and nothing while there is none", () => {
    expect(field({})).not.toContain('role="alert"');
    expect(field({ error: "Give a reason." })).toMatch(/role="alert">Give a reason\./);
  });

  it("keeps “(optional)” in its label's words, set apart from the name", () => {
    const markup = renderToStaticMarkup(
      createElement(Field, { label: "Note (optional)", children: (control) => createElement(TextInput, control) }),
    );
    expect(/<label[^>]*>(.*?)<\/label>/.exec(markup)?.[1]).toMatch(
      /^<span class="[^"]*strong[^"]*">Note<\/span> <span class="[^"]*optional[^"]*">\(optional\)<\/span>$/,
    );
  });

  it("gives two fields on one page two names", () => {
    const markup = renderToStaticMarkup(
      createElement("div", null, [
        createElement(Field, { key: 1, label: "A", children: (control) => createElement(TextInput, control) }),
        createElement(Field, { key: 2, label: "B", children: (control) => createElement(TextInput, control) }),
      ]),
    );
    const ids = [...markup.matchAll(/<input[^>]* id="([^"]*)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
});

/** A part on a page of its own, as a person types in it: what the box holds after, and what its form was told. */
function onPage(draw: (value: string, told: (value: string) => void) => ReactElement, start = "") {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const heard: string[] = [];
  function Form() {
    const [value, setValue] = useState(start);
    return draw(value, (next) => {
      heard.push(next);
      setValue(next);
    });
  }
  act(() => {
    root.render(createElement(Form));
  });
  const box = () => page.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  return {
    page,
    heard,
    box,
    /** The box left as the keys or a paste leave it, its caret where they do. */
    type(typed: string, caret = typed.length, inputType = "insertText") {
      const input = box();
      if (input === null) throw new Error("no box");
      act(() => {
        const kind = input instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement;
        Object.getOwnPropertyDescriptor(kind.prototype, "value")?.set?.call(input, typed);
        input.setSelectionRange(caret, caret);
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType }));
      });
    },
    done() {
      act(() => {
        root.unmount();
      });
      page.remove();
    },
  };
}

describe("a figure's box", () => {
  const figure = (value: string, extra: Partial<Parameters<typeof NumberInput>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(Field, {
        label: "Price",
        children: (control) => createElement(NumberInput, { ...control, ...extra, value, onChange: () => undefined }),
      }),
    );
  const read = (markup: string) => /<span class="[^"]*" aria-hidden="true">([^<]*)<\/span>/.exec(markup)?.[1];

  it("reads with India's commas at rest, and holds the figure as typed", () => {
    expect(read(figure("2200"))).toBe("2,200");
    expect(read(figure("250000.50"))).toBe("2,50,000.50");
    expect(attribute(figure("2200"), "input", "value")).toBe("2200");
  });

  it.each(["", "30", "007", "1.", "1e5"])("draws nothing over “%s”, which reads as it is", (typed) => {
    expect(read(figure(typed))).toBeUndefined();
  });

  it("sends the figure as typed, never its commas", () => {
    const form = onPage((value, told) =>
      createElement(NumberInput, {
        value,
        onChange: (event) => {
          told(event.target.value);
        },
      }),
    );
    // A number box takes no caret, so its value alone is set.
    const input = form.box();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "2200");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(form.heard).toEqual(["2200"]);
    form.done();
  });

  it("has a lock where it can be read and not changed, and none where it can", () => {
    expect(figure("30")).not.toContain("<svg");
    expect(figure("30", { readOnly: true })).toContain("<svg");
  });

  it("is named by its sign and its unit with its label, each a press on the box", () => {
    const markup = figure("30", { before: "Rs.", unit: "days" });
    const id = attribute(markup, "input", "id");
    const labels = [...markup.matchAll(/<label[^>]* for="([^"]*)"[^>]*>([^<]*)/g)].map(([, to, words]) => [to, words]);
    expect(labels).toEqual([
      [id, "Price"],
      [id, "Rs."],
      [id, "days"],
    ]);
  });
});

describe("a mobile number's box", () => {
  const mobile = (start = "") =>
    onPage(
      (value, told) =>
        createElement(Field, {
          label: "Mobile",
          children: (control) =>
            createElement(MobileInput, {
              ...control,
              prefix: "+91",
              value,
              onChange: (event) => {
                told(event.target.value);
              },
            }),
        }),
      start,
    );

  it.each([
    ["9810000001", "98100 00001"],
    ["+91 98100 00001", "98100 00001"],
    ["098100-00001", "98100 00001"],
    ["0091 98100 00001,", "98100 00001"],
    ["98100000012", "98100 000012"],
    ["", ""],
  ])("spaces “%s” itself, and tells its form the same", (typed, spaced) => {
    const form = mobile("98");
    form.type(typed);
    expect(form.box()?.value).toBe(spaced);
    expect(form.heard).toEqual([spaced]);
    form.done();
  });

  it("keeps the caret by its digit, so a digit in the middle is mended in place", () => {
    const form = mobile("98100 00001");
    form.type("981000 0001", 6);
    expect(form.box()?.value).toBe("98100 00001");
    // Six digits before it as typed, and six after the spacing, the space among them.
    expect(form.box()?.selectionStart).toBe(7);
    form.done();
  });

  it("goes past the space whichever way a digit is taken out", () => {
    expect(caretIn("98100 00001", 5, false)).toBe(5);
    expect(caretIn("98100 00001", 5, true)).toBe(6);
  });

  it("is named with its +91", () => {
    const form = mobile();
    expect([...((form.box() as HTMLInputElement).labels ?? [])].map((label) => label.textContent)).toEqual([
      "Mobile",
      "+91",
    ]);
    form.done();
  });
});

describe("a note's box", () => {
  const note = (length: number, max: number) =>
    renderToStaticMarkup(
      createElement(TextArea, { count: true, maxLength: max, value: "a".repeat(length), onChange: () => undefined }),
    );

  it("says how much is left at 30 characters or a tenth, whichever is more, and once it is full", () => {
    expect(note(69, 100)).not.toContain("left");
    expect(note(70, 100)).toContain(charactersLeft(30));
    expect(note(899, 1000)).not.toContain("left");
    expect(note(900, 1000)).toContain(charactersLeft(100));
    expect(note(100, 100)).toContain(charactersLeft(0));
  });

  it("is made as tall as its words where the browser does not size it itself", () => {
    const older = vi.spyOn(Reflect, "has").mockImplementation((on, name) => name !== "fieldSizing" && name in on);
    const tall = vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(120);
    const form = onPage(
      (value, told) =>
        createElement(TextArea, {
          value,
          onChange: (event) => {
            told(event.target.value);
          },
        }),
      "One line",
    );
    expect(form.page.querySelector("textarea")?.style.height).toBe("120px");
    form.done();
    tall.mockRestore();
    older.mockRestore();
  });
});

describe("a search box", () => {
  const search = (start: string, onKeyDown: () => void) =>
    onPage(
      (value, told) =>
        createElement(
          "div",
          { onKeyDown },
          createElement(SearchInput, { label: "Search clients", value, onChange: told }),
        ),
      start,
    );
  const escape = (box: Element | null) => {
    act(() => {
      box?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
  };

  it("clears with Escape once typed in, and leaves an empty box's Escape to its drawer", () => {
    let reached = 0;
    const form = search("rohan", () => {
      reached += 1;
    });
    escape(form.box());
    expect([form.box()?.value, reached]).toEqual(["", 0]);
    escape(form.box());
    expect(reached).toBe(1);
    form.done();
  });

  it("has a cross once typed in, which clears it and keeps the keyboard in it", () => {
    const form = search("rohan", () => undefined);
    const cross = form.page.querySelector("button");
    expect(cross?.getAttribute("aria-label")).toBe("Clear Search clients");
    act(() => {
      cross?.click();
    });
    expect(form.heard).toEqual([""]);
    expect(document.activeElement).toBe(form.box());
    expect(form.page.querySelector("button")).toBeNull();
    form.done();
  });
});

describe("a checkbox", () => {
  const markup = renderToStaticMarkup(
    createElement(Checkbox, { label: "I have checked", checked: false, onChange: () => undefined }),
  );

  it("is a native box, named by the words beside it", () => {
    expect(markup).toContain('type="checkbox"');
    expect(attribute(markup, "label", "for")).toBe(attribute(markup, "input", "id"));
  });

  it("shows some of what it ticks ticked, then all or none", () => {
    const page = document.createElement("div");
    const root = createRoot(page);
    const show = (some: boolean) => {
      act(() => {
        root.render(createElement(Checkbox, { some, checked: false, "aria-label": "All", onChange: () => undefined }));
      });
      return page.querySelector("input")?.indeterminate;
    };
    expect(show(true)).toBe(true);
    expect(show(false)).toBe(false);
    act(() => {
      root.unmount();
    });
  });
});

describe("what is ticked, chosen or turned", () => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  afterEach(() => {
    act(() => {
      root.render(null);
    });
  });
  const pressWords = (words: string) => {
    act(() => {
      [...page.querySelectorAll<HTMLElement>("span, p")].findLast((each) => each.textContent === words)?.click();
    });
  };

  it.each([
    ["tick", () => createElement(Checkbox, { label: "Same address" })],
    ["dot", () => createElement(Radio, { name: "address", label: "Same address" })],
  ])("a %s answers a press on its words", (_, draw) => {
    act(() => {
      root.render(draw());
    });
    pressWords("Same address");
    expect(page.querySelector("input")?.checked).toBe(true);
  });

  function Turned({ busy = false, link = false }: { busy?: boolean; link?: boolean }) {
    const [on, setOn] = useState(false);
    const words = link ? createElement("a", { href: "#notice" }, "Notice") : "Reminders";
    return createElement("div", null, [
      createElement("p", { key: 1, id: "reminders" }, words),
      createElement(Switch, {
        key: 2,
        checked: on,
        busy,
        labelledBy: "reminders",
        onToggle: () => {
          setOn(!on);
        },
      }),
    ]);
  }
  const turned = () => page.querySelector('[role="switch"]')?.getAttribute("aria-checked");

  it("a switch answers a press on its words, once", () => {
    act(() => {
      root.render(createElement(Turned));
    });
    pressWords("Reminders");
    expect(turned()).toBe("true");
    pressWords("Reminders");
    expect(turned()).toBe("false");
  });

  it.each([
    [true, "true"],
    [false, "false"],
  ])("a press on its row's second line turns a switch only where the whole row is its own (%s)", (wholeRow, after) => {
    function Row() {
      const [on, setOn] = useState(false);
      const turn = () => {
        setOn(!on);
      };
      const end = createElement(Switch, { checked: on, labelledBy: "row-name", wholeRow, onToggle: turn });
      return createElement(ListRow, { title: createElement("span", { id: "row-name" }, "Alerts"), meta: "Daily", end });
    }
    act(() => {
      root.render(createElement(Row));
    });
    pressWords("Daily");
    expect(turned()).toBe(after);
    act(() => {
      page.querySelector<HTMLElement>('[role="switch"]')?.click();
    });
    expect(turned()).toBe(after === "true" ? "false" : "true");
  });

  it("a switch stays as it is where its words are chosen to be copied, or pressed again at once", () => {
    act(() => {
      root.render(createElement(Turned));
    });
    const words = page.querySelector("#reminders");
    if (words === null) throw new Error("no words");
    act(() => {
      words.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    });
    expect(turned()).toBe("false");
    window.getSelection()?.selectAllChildren(words);
    pressWords("Reminders");
    expect(turned()).toBe("false");
    window.getSelection()?.removeAllRanges();
    pressWords("Reminders");
    expect(turned()).toBe("true");
  });

  it("a link among a switch's words goes where it says, and turns nothing", () => {
    act(() => {
      root.render(createElement(Turned, { link: true }));
    });
    act(() => {
      page.querySelector("a")?.click();
    });
    expect(turned()).toBe("false");
  });

  it("a busy switch does nothing, and says it is busy", () => {
    act(() => {
      root.render(createElement(Turned, { busy: true }));
    });
    pressWords("Reminders");
    act(() => {
      page.querySelector<HTMLElement>('[role="switch"]')?.click();
    });
    expect(turned()).toBe("false");
    expect(page.querySelector('[role="switch"]')?.getAttribute("aria-busy")).toBe("true");
  });

  it("a switch stands where it was put while it is sent, and goes back if that fails", async () => {
    let answer = (): void => undefined;
    function Sent() {
      const [busy, setBusy] = useState(false);
      return createElement(Switch, {
        checked: false,
        busy,
        labelledBy: "none",
        onToggle: () => {
          setBusy(true);
          answer = () => {
            setBusy(false);
          };
        },
      });
    }
    act(() => {
      root.render(createElement(Sent));
    });
    act(() => {
      page.querySelector<HTMLElement>('[role="switch"]')?.click();
    });
    expect(turned()).toBe("true");
    await act(async () => {
      answer();
      await Promise.resolve();
    });
    expect(turned()).toBe("false");
  });
});

describe("a way with boxes of its own", () => {
  it("keeps them in view and at rest while another is chosen, and typing in one chooses it", () => {
    const way = (chosen: boolean) =>
      createElement(RadioWithFields, {
        label: "Type a code",
        name: "way",
        chosen,
        onChoose: () => undefined,
        children: createElement(TextInput, { "aria-label": "Code" }),
      });
    const bare = (markup: string) => markup.replace(' checked=""', "");
    expect(renderToStaticMarkup(way(true))).toContain(' checked=""');
    expect(bare(renderToStaticMarkup(way(false)))).toBe(bare(renderToStaticMarkup(way(true))));

    const form = onPage((value, told) =>
      createElement(RadioWithFields, {
        label: "Type a code",
        name: "way",
        chosen: value !== "",
        onChoose: () => undefined,
        children: createElement(TextInput, {
          value,
          type: "text",
          onChange: (event) => {
            told(event.target.value);
          },
        }),
      }),
    );
    const dot = () => form.page.querySelector<HTMLInputElement>('input[type="radio"]')?.checked;
    const code = form.page.querySelector<HTMLInputElement>('input[type="text"]');
    expect([dot(), code?.disabled]).toEqual([false, false]);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(code, "MANE10");
      code?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect([dot(), form.heard]).toEqual([true, ["MANE10"]]);
    form.done();
  });
});

describe("a list to choose from", () => {
  const sent: string[] = [];
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const cities = (count: number): readonly Choice[] =>
    Array.from({ length: count }, (_, at): Choice => {
      const value = `c${String(at)}`;
      const name = `City ${String(at)}`;
      return at > 8 ? [value, name, "Closed"] : [value, name];
    });

  function City({ count }: { count: number }) {
    const [city, setCity] = useState("c0");
    return createElement(Field, {
      label: "City",
      children: (control) =>
        createElement(
          Select,
          {
            ...control,
            value: city,
            onChange: (event) => {
              sent.push(event.target.value);
              setCity(event.target.value);
            },
          },
          createElement(ChoiceOptions, { choices: cities(count) }),
        ),
    });
  }
  const pointer = (fine: boolean) => {
    vi.stubGlobal("matchMedia", (condition: string) => ({
      matches: fine && condition === "(pointer: fine)",
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  };
  const select = () => {
    const found = page.querySelector("select");
    if (found === null) throw new Error("no list");
    return found;
  };
  /** The press as the browser sends it, and whether its own list was held back. */
  const press = async (pointerType = "mouse"): Promise<boolean> => {
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
    await act(async () => {
      select().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType }));
      select().dispatchEvent(down);
      await vi.dynamicImportSettled();
    });
    return down.defaultPrevented;
  };
  const list = () => page.querySelector('[role="listbox"]');
  const draw = (count: number) => {
    act(() => {
      root.render(createElement(City, { count }));
    });
  };

  beforeEach(() => {
    sent.length = 0;
    pointer(true);
    // jsdom lays nothing out, so has nothing to scroll.
    Element.prototype.scrollIntoView = () => undefined;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    act(() => {
      root.render(null);
    });
  });

  it("over ten, a mouse opens a list to search, named as the box is, each in its group", async () => {
    draw(11);
    expect(await press()).toBe(true);
    expect(list()?.getAttribute("aria-label")).toBe("City");
    expect(page.querySelector('[role="combobox"]')).not.toBeNull();
    expect(page.querySelector('[aria-selected="true"]')?.textContent).toBe("City 0");
    expect([...page.querySelectorAll('[role="option"]')].at(-1)?.textContent).toBe("City 10Closed");
  });

  it("sends what is chosen as the browser's own list would, once, and gives the keyboard back", async () => {
    draw(11);
    await press();
    act(() => {
      page.querySelectorAll<HTMLElement>('[role="option"]')[3]?.click();
    });
    expect(sent).toEqual(["c3"]);
    expect(select().value).toBe("c3");
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(select());
  });

  it("sends nothing where the one chosen is chosen again, or it is closed", async () => {
    draw(11);
    await press();
    act(() => {
      page.querySelectorAll<HTMLElement>('[role="option"]')[0]?.click();
    });
    await press();
    act(() => {
      page
        .querySelector('[role="combobox"]')
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(list()).toBeNull();
    expect(sent).toEqual([]);
  });

  it("closes at a second press on its box", async () => {
    draw(11);
    await press();
    expect(await press()).toBe(true);
    expect(list()).toBeNull();
  });

  it.each([" ", "Enter", "ArrowDown"])("opens from the keyboard with “%s”", async (key) => {
    draw(11);
    await act(async () => {
      select().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await vi.dynamicImportSettled();
    });
    expect(list()).not.toBeNull();
  });

  it("leaves ten to the browser's own list, and a finger's press on any", async () => {
    draw(10);
    expect(await press()).toBe(false);
    draw(11);
    expect(await press("touch")).toBe(false);
    pointer(false);
    expect(await press()).toBe(false);
    expect(list()).toBeNull();
  });
});

describe("the fields' look", () => {
  const css = readFileSync("packages/ui/field.module.css", "utf8");

  it("edges a field at 3:1 against paper and white, as ADR 0025 item 36 rules for every field", () => {
    const tokens = readFileSync("packages/brand/tokens.css", "utf8");
    const ticks = readFileSync("packages/ui/ticks.module.css", "utf8");
    const base = readFileSync("packages/ui/base.css", "utf8");
    // A place may give its boxes an edge of its own, and none has one until it does.
    expect(/^ {2}\.box \{[^}]*\}/m.exec(css)?.[0]).toContain(
      "border: var(--hairline) solid var(--box-edge, var(--ui-line-control));",
    );
    expect(base).toContain("--box-edge: initial;");
    expect(/^ {2}\.tick \{[^}]*\}/m.exec(ticks)?.[0]).toContain(
      "border: var(--hairline) solid var(--ui-line-control);",
    );
    expect(tokens).toContain("--ui-line-control: var(--stone);");
    expect(css).not.toContain("--ui-line)");
  });

  it("draws its focus ring inside the box, where a panel’s edge cannot cut it", () => {
    expect(css).toMatch(/outline-offset: var\(--focus-inset\)/);
  });
});
