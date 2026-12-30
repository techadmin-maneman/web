// The one question (packages/ui/ConfirmSheet.tsx, QuestionDrawer.tsx): it opens on No, every way out of it is No, its act
// goes once and is waited for, a refusal keeps it open, and in the console it stands in the drawer already open, its two
// answers in the foot's place.

import {
  act,
  createElement,
  Fragment,
  lazy,
  Suspense,
  useContext,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckPanel } from "../../packages/ui/CheckPanel.tsx";
import { ConfirmSheet, type QuestionProps } from "../../packages/ui/ConfirmSheet.tsx";
import { QuestionPlace, type PlacedQuestion } from "../../packages/ui/question-place.ts";
import { DeleteAction } from "../../packages/ui/DeleteAction.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DrawerChanged } from "../../packages/ui/hold-open.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { afterSheets } from "../../packages/ui/sheetHistory.ts";
import { MEDIA } from "@maneman/brand/breakpoints";
import { askedIn, CLOSE, deleting, DISMISS } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const YES = "Refund Rs. 2,000";
const REFUSED = "The refund didn’t go through.";

let page: HTMLElement;
let root: Root;
let said: string[];

const draw = (children: ReactNode) => {
  act(() => {
    root.render(children);
  });
};
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name && each.closest("[hidden]") === null,
  );
const press = (name: string) => {
  const found = button(name);
  if (found === undefined) throw new Error(`No button "${name}"`);
  act(() => {
    found.click();
  });
};
const dialogs = () => [...document.querySelectorAll("dialog[open]")];
const isFocused = (name: string) => document.activeElement === button(name);
/** Escape, as the browser asks a dialog to close. */
const escape = () => {
  act(() => {
    dialogs()
      .at(-1)
      ?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
};
const frame = () =>
  act(async () => {
    await new Promise((done) => requestAnimationFrame(done));
  });

/** Once the entry of a question or drawer that has gone is out of the history. */
const historySettled = () =>
  act(async () => {
    await Promise.resolve();
    await new Promise<void>((done) => {
      afterSheets(done);
    });
  });

/** What a write answers, when the test says so. */
function answered<T>() {
  let give: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    give = resolve;
  });
  return {
    promise,
    give: (value: T) =>
      act(async () => {
        give(value);
        await promise;
      }),
  };
}

const no = () => {
  said.push("no");
};
const question = (props: Partial<QuestionProps> = {}) =>
  createElement(ConfirmSheet, {
    yes: YES,
    onNo: no,
    onYes: () => {
      said.push("yes");
    },
    ...props,
  });
const inConsole = (children: ReactNode) => createElement(QuestionPlace, { value: QuestionDrawer }, children);

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  said = [];
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a question's act", () => {
  it("is red for what cannot be put back, and the house's own for the rest", () => {
    draw(question({ tone: "danger" }));
    expect(button(YES)?.className).toMatch(/destructive/);
    draw(question());
    expect(button(YES)?.className).not.toMatch(/destructive/);
    expect(button(YES)?.className).toMatch(/primary/);
  });

  it.each([
    ["destructive", /destructive/],
    ["danger", /primary/],
    ["primary", /primary/],
  ] as const)("is drawn as a delete's own tone asks: %s", (tone, look) => {
    draw(
      createElement(DeleteAction, {
        name: "Bandra",
        tone,
        send: () => new Promise<never>(() => undefined),
        refusal: () => REFUSED,
        onDeleted: () => undefined,
      }),
    );
    press(deleting.label("Bandra"));
    expect(button(deleting.confirm)?.className).toMatch(look);
  });

  it("waits for a box it needs, and sends once that is filled", () => {
    let filled = false;
    const press_ = (send: () => void) => () => {
      if (filled) send();
    };
    draw(question({ press: press_ }));
    press(YES);
    expect(said).toEqual([]);
    filled = true;
    press(YES);
    expect(said).toEqual(["yes"]);
  });
});

describe("a question in a sheet", () => {
  it("is named by its act, and opens on No, which comes first", () => {
    draw(question());
    expect(document.querySelector("dialog h2")?.textContent).toBe(`${YES}?`);
    expect([...document.querySelectorAll("dialog button")].map((each) => each.textContent)).toEqual([
      DISMISS.cancel,
      YES,
    ]);
    expect(isFocused(DISMISS.cancel)).toBe(true);
  });

  it("takes Escape for No, and a tap outside for nothing", () => {
    draw(question());
    escape();
    expect(said).toEqual(["no"]);
    act(() => {
      for (const type of ["pointerdown", "click"]) {
        dialogs()[0]?.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 5, clientY: 5 }));
      }
    });
    expect(said).toEqual(["no"]);
  });

  it("sends its act once, waits for it with no way out, and keeps a refusal above its buttons", async () => {
    const answer = answered<string | null>();
    let sent = 0;
    draw(
      question({
        onYes: () => {
          sent += 1;
          return answer.promise;
        },
      }),
    );
    press(YES);
    press(YES);
    expect(sent).toBe(1);
    expect(button(YES)?.getAttribute("aria-busy")).toBe("true");
    expect(button(DISMISS.cancel)?.getAttribute("aria-disabled")).toBe("true");
    escape();
    expect(said).toEqual([]);

    await answer.give(REFUSED);
    const refusal = document.querySelector("dialog [role=alert]");
    expect(refusal?.textContent).toContain(REFUSED);
    const isAbove = refusal?.compareDocumentPosition(button(YES) ?? page) === Node.DOCUMENT_POSITION_FOLLOWING;
    expect(isAbove).toBe(true);
    expect(button(YES)?.getAttribute("aria-busy")).toBeNull();
    escape();
    expect(said).toEqual(["no"]);
  });

  it("marks the box and sends nothing until the word asked for is typed", async () => {
    draw(question({ typed: "Turn on" }));
    const box = document.querySelector("input");
    press(YES);
    expect(said).toEqual([]);
    expect(box?.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement === box).toBe(true);
    act(() => {
      Reflect.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "turn on");
      box?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(box?.getAttribute("aria-invalid")).toBeNull();
    press(YES);
    await frame();
    expect(said).toEqual(["yes"]);
  });

  it("stands its answers one under the other where either takes more than two lines, and side by side again", () => {
    let lines = 3;
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => lines * 20);
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      ...{ paddingTop: "0px", paddingBottom: "0px", lineHeight: "20px" },
    } as CSSStyleDeclaration);
    draw(question());
    const answers = button(YES)?.parentElement;
    expect(answers?.dataset.stacked).toBe("");
    lines = 2;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(answers?.dataset.stacked).toBeUndefined();
  });

  it("says a change as what it is now and what it would be", () => {
    draw(question({ change: [{ now: "10:00 am", next: "12:30 pm" }] }));
    expect(document.querySelector("dialog p")?.textContent).toBe("10:00 am → 12:30 pm");
  });
});

/** A drawer of the console with an act that asks. */
function Record({
  onYes,
  asks,
  children,
}: {
  readonly onYes?: () => Promise<string | null>;
  readonly asks?: Partial<QuestionProps>;
  readonly children?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  return createElement(
    Drawer,
    {
      title: "Rohan",
      // What is drawn follows, as this call's own children.
      children: null,
      onClose: () => {
        said.push("closed");
      },
      onSubmit: () => {
        said.push("submitted");
      },
      foot: createElement("button", { type: "button" }, "Save"),
    },
    createElement(
      "button",
      {
        type: "button",
        onClick: () => {
          setAsking(true);
        },
      },
      "Ask",
    ),
    children,
    asking &&
      question({
        body: "It reaches their card.",
        onNo: () => {
          said.push("no");
          setAsking(false);
        },
        ...(onYes === undefined ? {} : { onYes }),
        ...asks,
      }),
  );
}

/** Another act in the same drawer that asks. */
function Another() {
  const [asking, setAsking] = useState(false);
  const open = {
    type: "button",
    onClick: () => {
      setAsking(true);
    },
  } as const;
  const no = () => {
    setAsking(false);
  };
  return createElement(
    Fragment,
    null,
    createElement("button", open, "Ask another"),
    asking && createElement(ConfirmSheet, { yes: "Take it off", onYes: no, onNo: no }),
  );
}

const foot = () => document.querySelector("[data-panel-foot]");
const asked = () => document.querySelector("[data-question]");

describe("a question in the console", () => {
  it("stands at the end of the open drawer's body, its answers in the foot's place until it is answered", async () => {
    draw(inConsole(createElement(Record)));
    button("Ask")?.focus();
    press("Ask");
    expect(dialogs()).toHaveLength(1);
    expect(document.querySelector("[data-drawer-body]")?.lastElementChild === asked()).toBe(true);
    expect(button("Save")).toBeUndefined();
    expect(foot()?.contains(button(YES) ?? null)).toBe(true);
    expect(isFocused(DISMISS.cancel)).toBe(true);
    const group = button(YES)?.closest("[role=group]");
    const read = (name: string) => document.getElementById(group?.getAttribute(name) ?? "")?.textContent;
    expect(read("aria-labelledby")).toBe(`${YES}?`);
    expect(read("aria-describedby")).toBe("It reaches their card.");

    press(DISMISS.cancel);
    await frame();
    expect(asked()).toBeNull();
    expect(button("Save")).toBeDefined();
    expect(isFocused("Ask")).toBe(true);
  });

  it.each([
    ["Escape", escape],
    [
      "the cross",
      () => {
        press(CLOSE);
      },
    ],
  ])("takes %s for No, and the drawer stays until the next", (_name, leave) => {
    draw(inConsole(createElement(Record)));
    press("Ask");
    leave();
    expect(said).toEqual(["no"]);
    leave();
    expect(said).toEqual(["no", "closed"]);
  });

  it.each([
    ["a phone", true],
    ["a desk", false],
  ])("takes Back for No on %s, in a drawer already open and in one of its own", async (_name, isPhone) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: isPhone && query === MEDIA.phone,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const back = () =>
      act(async () => {
        const stepped = new Promise((heard) => {
          window.addEventListener("popstate", heard, { once: true });
        });
        window.history.back();
        await stepped;
      });
    draw(inConsole(createElement(Record)));
    press("Ask");
    await back();
    expect(said).toEqual(["no"]);
    expect(asked()).toBeNull();
    expect(dialogs()).toHaveLength(1);

    said = [];
    draw(null);
    await historySettled();
    draw(inConsole(question()));
    await back();
    expect(said).toEqual(["no"]);
  });

  it("hears nothing in a press outside, and sends no form beneath it", () => {
    draw(inConsole(createElement(Record)));
    press("Ask");
    act(() => {
      for (const type of ["pointerdown", "click"]) {
        dialogs()[0]?.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 5, clientY: 5 }));
      }
      document.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(said).toEqual([]);
    expect(asked()).not.toBeNull();
  });

  // A record's own rows and acts are forms in its body: pressed, they are what is meant, not the question left standing.
  it("is No to a form of the body's own that is sent, which goes, and is held while its act is on its way", async () => {
    const answer = answered<string | null>();
    const Row = () =>
      createElement(
        "form",
        {
          id: "row",
          onSubmit: (event: SyntheticEvent) => {
            event.preventDefault();
            said.push("row");
          },
        },
        createElement("button", null, "Retire"),
      );
    function Plain() {
      const [asking, setAsking] = useState(true);
      return createElement(
        Drawer,
        { title: "Rohan", children: null, onClose: () => undefined, foot: createElement("button", null, "Save") },
        createElement(Row),
        asking &&
          question({
            onYes: () => answer.promise,
            onNo: () => {
              said.push("no");
              setAsking(false);
            },
          }),
      );
    }
    draw(inConsole(createElement(Plain)));
    press(YES);
    press("Retire");
    expect(said).toEqual([]);
    await answer.give(REFUSED);
    press("Retire");
    await frame();
    expect(said).toEqual(["no", "row"]);
    expect(asked()).toBeNull();
    expect(button("Save")).toBeDefined();
  });

  describe("over a form", () => {
    /** A box, and a day picked, which tells the drawer alone. */
    function Boxes({ named }: { readonly named: string }) {
      const changed = useContext(DrawerChanged);
      return createElement(
        Fragment,
        null,
        createElement("input", { "aria-label": `${named} box` }),
        createElement("button", { type: "button", onClick: changed }, `${named} day`),
      );
    }
    const box = (named: string) => document.querySelector<HTMLInputElement>(`[aria-label="${named} box"]`);
    const tell = (named: string, type: string) => {
      act(() => {
        box(named)?.dispatchEvent(new Event(type, { bubbles: true }));
      });
    };
    const over = (props: Partial<QuestionProps> = {}) => {
      const asks = { children: createElement(Boxes, { named: "Asked" }), typed: "Rohan", ...props };
      draw(inConsole(createElement(Record, { asks }, createElement(Boxes, { named: "Behind" }))));
      press("Ask");
    };

    it("is No once a box behind it is typed in, or a day behind it picked", () => {
      over();
      tell("Behind", "input");
      expect(said).toEqual(["no"]);
      expect(asked()).toBeNull();
      press("Ask");
      press("Behind day");
      expect(said).toEqual(["no", "no"]);
      expect(asked()).toBeNull();
    });

    it("stands for what is filled in the question itself, and for a box only left", () => {
      over();
      tell("Asked", "input");
      press("Asked day");
      act(() => {
        asked()
          ?.querySelector("input:not([aria-label])")
          ?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      tell("Behind", "change");
      expect(said).toEqual([]);
      expect(asked()).not.toBeNull();
    });

    it("stands while its act is on its way, what was filled in it and behind it out of reach until it is answered", async () => {
      const answer = answered<string | null>();
      over({ typed: undefined, onYes: () => answer.promise });
      const out = () => ["Asked", "Behind"].filter((named) => (box(named)?.closest("[inert]") ?? null) !== null);
      expect(out()).toEqual([]);
      press(YES);
      expect(out()).toEqual(["Asked", "Behind"]);
      tell("Behind", "input");
      press("Behind day");
      expect(said).toEqual([]);
      await answer.give(REFUSED);
      expect(out()).toEqual([]);
      expect(asked()?.textContent).toContain(REFUSED);
    });
  });

  it("holds the drawer while its act is on its way", async () => {
    const answer = answered<string | null>();
    draw(inConsole(createElement(Record, { onYes: () => answer.promise })));
    press("Ask");
    press(YES);
    expect(button(CLOSE)).toBeUndefined();
    escape();
    expect(said).toEqual([]);
    await answer.give(REFUSED);
    expect(asked()?.textContent).toContain(REFUSED);
    expect(button(CLOSE)).toBeDefined();
  });

  it("stands one at a time: another asked is No to the first, and its answer gives the foot back", async () => {
    draw(inConsole(createElement(Record, null, createElement(Another))));
    press("Ask");
    button("Ask another")?.focus();
    press("Ask another");
    await frame();
    expect(said).toEqual(["no"]);
    expect(document.querySelectorAll("[data-question]")).toHaveLength(1);
    expect(asked()?.textContent).toContain("Take it off?");
    expect(foot()?.querySelectorAll("[role=group]")).toHaveLength(1);
    expect(button("Save")).toBeUndefined();
    expect(isFocused(DISMISS.cancel)).toBe(true);

    press(DISMISS.cancel);
    await frame();
    expect(asked()).toBeNull();
    expect(button("Save")).toBeDefined();
    expect(isFocused("Ask another")).toBe(true);
  });

  it("asks nothing over one whose act is on its way, which says alone what came of it", async () => {
    const answer = answered<string | null>();
    draw(inConsole(createElement(Record, { onYes: () => answer.promise }, createElement(Another))));
    press("Ask");
    press(YES);
    press("Ask another");
    await frame();
    await answer.give(REFUSED);
    expect(document.querySelectorAll("[data-question]")).toHaveLength(1);
    expect(asked()?.textContent).toContain(REFUSED);
    expect(foot()?.querySelectorAll("[role=group]")).toHaveLength(1);
  });

  it("stands the one asked last where both were asked while its part was loading", async () => {
    const part = answered<{ default: typeof QuestionDrawer }>();
    const Loaded = lazy(() => part.promise);
    const Late = (asked: PlacedQuestion) => createElement(Suspense, null, createElement(Loaded, asked));
    const ask = (name: string) =>
      createElement(DeleteAction, {
        key: name,
        name,
        send: () => new Promise<never>(() => undefined),
        refusal: () => REFUSED,
        onDeleted: () => undefined,
      });
    const both = createElement(Record, null, ask("One"), ask("Two"));
    draw(createElement(QuestionPlace, { value: Late }, both));
    press(deleting.label("Two"));
    press(deleting.label("One"));
    await part.give({ default: QuestionDrawer });
    await frame();
    const titles = [...document.querySelectorAll("[data-question] h3")].map((title) => title.textContent);
    expect(titles).toEqual([askedIn(deleting.warning("One"))[0]]);
    expect(isFocused(DISMISS.cancel)).toBe(true);
  });

  it("keeps the one asked first gone while the one asked after it is on its way", async () => {
    function Two() {
      const [isGoing, setIsGoing] = useState(false);
      const send = () => {
        setIsGoing(true);
        return new Promise<never>(() => undefined);
      };
      const refusal = () => REFUSED;
      const onDeleted = () => undefined;
      return ["One", "Two"].map((name) =>
        createElement(DeleteAction, { key: name, name, disabled: isGoing, send, refusal, onDeleted }),
      );
    }
    draw(inConsole(createElement(Record, null, createElement(Two))));
    press(deleting.label("Two"));
    press(deleting.label("One"));
    await frame();
    press(deleting.confirm);
    await frame();
    const titles = [...document.querySelectorAll("[data-question] h3")].map((title) => title.textContent);
    expect(titles).toEqual([askedIn(deleting.warning("One"))[0]]);
    expect(foot()?.querySelectorAll("[role=group]")).toHaveLength(1);
    expect(foot()?.querySelector("[aria-busy=true]")).not.toBeNull();
  });

  it("opens a drawer titled by the question where none is open", () => {
    draw(inConsole(question()));
    expect(dialogs()).toHaveLength(1);
    expect(document.querySelector("dialog h2")?.textContent).toBe(`${YES}?`);
    expect(isFocused(DISMISS.cancel)).toBe(true);
    press(CLOSE);
    expect(said).toEqual(["no"]);
    act(() => {
      for (const type of ["pointerdown", "click"]) {
        dialogs()[0]?.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 5, clientY: 5 }));
      }
    });
    expect(said).toEqual(["no"]);
  });
});

describe("the questions drawn as it", () => {
  it("a delete keeps its button, asks its warning, and says a refusal in the question", async () => {
    let ok = false;
    const gone: string[] = [];
    draw(
      inConsole(
        createElement(DeleteAction<null>, {
          name: "Bandra",
          send: () =>
            Promise.resolve(ok ? ({ ok: true, body: null } as const) : ({ ok: false, code: "in_use" } as const)),
          refusal: (code) => `Refused: ${code}`,
          onDeleted: () => {
            gone.push("gone");
          },
        }),
      ),
    );
    press(deleting.label("Bandra"));
    expect(button(deleting.label("Bandra"))).toBeDefined();
    expect(document.querySelector("dialog h2")?.textContent).toBe("Delete Bandra?");
    expect(document.querySelector("[data-drawer-body]")?.textContent).toBe("This can’t be undone.");
    await act(async () => {
      button(deleting.confirm)?.click();
      await Promise.resolve();
    });
    expect(document.querySelector("dialog [role=alert]")?.textContent).toContain("Refused: in_use");
    ok = true;
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].at(-1);
    await act(async () => {
      confirm?.click();
      await Promise.resolve();
    });
    expect(gone).toEqual(["gone"]);
    expect(dialogs()).toHaveLength(0);
  });

  it("a check says its lines and what its caller was refused", () => {
    const check = (refused: string | null) =>
      createElement(
        Fragment,
        null,
        createElement(CheckPanel, { lines: ["Price: 2,000 → 2,200"], busy: false, refused, onSend: no, onBack: no }),
      );
    draw(inConsole(check(null)));
    expect(document.querySelector("[data-drawer-body]")?.textContent).toBe("Price: 2,000 → 2,200");
    expect(isFocused(DISMISS.back)).toBe(true);
    draw(inConsole(check(REFUSED)));
    expect(document.querySelector("dialog [role=alert]")?.textContent).toContain(REFUSED);
  });
});
