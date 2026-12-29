// One Undo at a time (packages/ui/one-undo.ts): what takes a row's Undo down, what waits while one is on its way, and
// the page read again after it (`readNow`, packages/ui/useLoad.ts).

import { act, createElement, useCallback, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button, type ButtonProps } from "../../packages/ui/Button.tsx";
import { CancelButton } from "../../packages/ui/CancelButton.tsx";
import { ConfirmSheet } from "../../packages/ui/ConfirmSheet.tsx";
import { EditableRow } from "../../packages/ui/EditableRow.tsx";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { UndoOut } from "../../packages/ui/icon-actions.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo, sayKept } from "../../packages/ui/one-undo.ts";
import { questionPlaced, undoBegun, useUndoOut, workBegun } from "../../packages/ui/undo-out.ts";
import { hearSaid, say, saidNow } from "../../packages/ui/say.ts";
import { Switch } from "../../packages/ui/Switch.tsx";
import { dataChanged, readNow, useLiveLoad, useLoad, type Answered } from "../../packages/ui/useLoad.ts";
import { useModal } from "../../packages/ui/useModal.ts";
import { EDITING, states, tables, TOO_LATE } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

let page: HTMLElement;
let root: Root;
const heard = vi.fn();
const undo = () => Promise.resolve(null);
const unread = vi.fn();
const undoes = oneUndo((put) => put());
const turns = () => new Promise((done) => setTimeout(done, 0));

function Waits({ children }: { children?: ReactNode }) {
  return createElement(UndoOut, { value: useUndoOut() }, children);
}
const draw = (...parts: ReactNode[]) => {
  act(() => {
    root.render([
      createElement(Messages, { key: "messages", undoes }),
      createElement(Waits, { key: "page" }, ...parts),
    ]);
  });
};
const at = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const saved = (over: object = {}) => {
  act(() => {
    say({ words: EDITING.saved, undo, passing: true, ...over });
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  heard.mockClear();
  unread.mockClear();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
});

const part = (name: string, props: object = {}, ...children: ReactNode[]) =>
  createElement(name, { id: "it", onClick: heard, ...props }, ...children);
const key = (name: string) => () => at("#it").dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
const event = (type: string) => () => at("#it").dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
const click = () => {
  at("#it").click();
};

type Kind = readonly [name: string, element: ReactNode, does: () => unknown];
const BEGIN: readonly Kind[] = [
  ["a button", createElement(Button, { id: "it", variant: "secondary", onClick: heard }), click],
  ["a tick", part("input", { type: "checkbox" }), click],
  ["a list's choice", part("li", { role: "option" }), click],
  ["a day", part("div", { role: "gridcell" }), click],
  ["a form", part("form", { onSubmit: heard }), event("submit")],
  ["Enter in a list's search", part("input", { role: "combobox", onKeyDown: heard }), key("Enter")],
  ["Space on a list's choice", part("li", { role: "option", onKeyDown: heard }), key(" ")],
];
/** What cannot be refused without its box and the page falling apart. */
const LET_BY: readonly Kind[] = [
  ["a choice in a select", part("select", { onChange: heard }), event("change")],
  ["a file dropped", part("div", { onDrop: heard }), event("drop")],
];
const HARMLESS: readonly Kind[] = [
  ["a link", part("a", { href: "#it" }), click],
  ["Cancel", createElement(CancelButton, { id: "it", onClick: heard }), click],
  ["words typed", part("input", { onChange: heard }), event("input")],
  ["Space in a list's search", part("input", { role: "combobox", onKeyDown: heard }), key(" ")],
  ["Enter in a box", part("textarea", { onKeyDown: heard }), key("Enter")],
  ["a button at work", createElement(Button, { id: "it", variant: "secondary", busy: true }), click],
];

describe("an Undo offered", () => {
  it.each([...BEGIN, ...LET_BY])("goes with its message at %s, which is then heard", (_name, element, does) => {
    draw(element);
    saved();
    act(() => void does());
    expect(saidNow()).toBeNull();
    expect(heard).toHaveBeenCalled();
  });

  it.each(HARMLESS)("stays at %s", (_name, element, does) => {
    draw(element);
    saved();
    act(() => void does());
    expect(saidNow()?.undo).toBeDefined();
  });

  it("goes at the words of a switch, and as a write goes that no press began", () => {
    const name = createElement("span", { id: "it" }, "Served");
    draw(name, createElement(Switch, { checked: false, busy: false, labelledBy: "it", onToggle: heard } as never));
    saved();
    act(click);
    expect([saidNow(), heard.mock.calls.length]).toEqual([null, 1]);
    saved();
    act(() => {
      writeSent()();
    });
    expect(saidNow()).toBeNull();
  });

  it("takes Saved with no Undo along, and leaves why one was refused until a question would lie under it", () => {
    draw(BEGIN[0]?.[1]);
    saved({ undo: undefined });
    act(click);
    expect(saidNow()).toBeNull();
    saved({ undo: undefined, tone: "failed", words: "Zone: refused" });
    act(click);
    expect(saidNow()?.words).toBe("Zone: refused");
    draw(createElement(ConfirmSheet, { title: "Delete it?", yes: "Delete", onYes: heard, onNo: heard }));
    expect(saidNow()).toBeNull();
  });
});

describe("an Undo offered as dialogs open and close", () => {
  function Dialog() {
    const dialog = useRef<HTMLDialogElement>(null);
    useModal(dialog);
    return createElement("dialog", { ref: dialog });
  }
  it("goes as one opens with no press, and not as one closes and that beneath comes back to the top", () => {
    const first = createElement(Dialog, { key: 1 });
    draw();
    saved();
    draw(first);
    expect(saidNow()).toBeNull();
    draw(first, createElement(Dialog, { key: 2 }));
    saved();
    draw(first);
    expect(saidNow()?.undo).toBeDefined();
  });
});

describe("an Undo on its way", () => {
  let end: () => void;
  beforeEach(() => {
    act(() => {
      end = undoBegun();
    });
  });
  afterEach(() => {
    act(() => {
      end();
    });
  });

  it.each(BEGIN)("holds %s", (_name, element, does) => {
    draw(element);
    act(() => void does());
    expect(heard).not.toHaveBeenCalled();
  });

  it.each([...LET_BY, ...HARMLESS.slice(0, 5)])("lets %s by", (name, element, does) => {
    draw(element);
    act(() => void does());
    if (name !== "words typed") expect(heard).toHaveBeenCalled();
  });

  it("never holds the way to the SOS, which does not say that it waits", () => {
    draw(
      createElement(Button, { id: "it", variant: "primary", "data-at-once": "", onClick: heard } as ButtonProps, "SOS"),
    );
    expect(at("#it").hasAttribute("aria-disabled")).toBe(false);
    act(click);
    expect(heard).toHaveBeenCalledOnce();
  });

  it("lets a question's No by, and holds its Yes", () => {
    const asks = { title: "Delete it?", yes: "Delete", no: "Keep it" };
    const [yes, no] = [vi.fn(), vi.fn()];
    draw(createElement(ConfirmSheet, { ...asks, onYes: yes, onNo: no }));
    const answers = [...document.querySelectorAll("dialog button")];
    for (const words of [asks.yes, asks.no]) {
      act(() => {
        answers.find((each) => each.textContent === words)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    }
    expect([yes.mock.calls.length, no.mock.calls.length]).toEqual([0, 1]);
  });

  it("has a button say that it waits, and act once it has ended", () => {
    draw(BEGIN[0]?.[1]);
    expect(at("#it").getAttribute("aria-disabled")).toBe("true");
    act(() => {
      end();
    });
    expect(at("#it").hasAttribute("aria-disabled")).toBe(false);
    act(click);
    expect(heard).toHaveBeenCalledOnce();
    // The next test's own `end` is made anew; this one's is called once more after it.
    end = () => undefined;
  });

  it("holds nothing in the app drawn after a session's end", () => {
    draw(BEGIN[0]?.[1]);
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    draw(BEGIN[0]?.[1]);
    expect(at("#it").hasAttribute("aria-disabled")).toBe(false);
    act(click);
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe("Saved offers an Undo", () => {
  const row = (during: () => void) =>
    createElement(EditableRow<string>, {
      label: "Reach",
      value: "30 km",
      words: EDITING,
      start: () => "30",
      save: async () => {
        during();
        await turns();
        return null;
      },
      isNew: true,
      children: (control, typed) => createElement("input", { ...control, value: typed, readOnly: true }),
    });
  const save = async () => {
    act(() => {
      at(`[aria-label="${EDITING.change} Reach"]`).click();
    });
    await act(async () => {
      at('button[type="submit"]').click();
      await turns();
      await turns();
    });
  };

  it("where nothing else is under way", async () => {
    draw(row(() => undefined));
    await save();
    expect([saidNow()?.words, saidNow()?.undo !== undefined]).toEqual([EDITING.saved, true]);
  });

  it("not where another act was, or began as it was saved", async () => {
    const ended = workBegun();
    draw(row(() => undefined));
    await save();
    expect([saidNow()?.words, saidNow()?.undo]).toEqual([EDITING.saved, undefined]);
    ended();
    draw(
      row(() => {
        window.dispatchEvent(new Event("submit"));
        page.dispatchEvent(new Event("drop", { bubbles: true }));
      }),
    );
    await save();
    expect([saidNow()?.words, saidNow()?.undo]).toEqual([EDITING.saved, undefined]);
  });
});

describe("an Undo is offered for a minute at most", () => {
  const MINUTE = 60_000;
  const back = vi.fn(undo);
  const isOffered = () => saidNow()?.undo !== undefined;
  const pass = (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };
  const hidePage = () => {
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    hidden.mockRestore();
  };
  const keep = () => {
    act(() => {
      sayKept("Reach")(back);
    });
  };
  beforeEach(() => {
    vi.useFakeTimers();
    back.mockClear();
    hearSaid();
  });

  // Nothing draws the message here, so nothing else takes it down: as one pointed at stays.
  it("and goes by itself after it, but not while it is on its way", () => {
    keep();
    pass(MINUTE - 1);
    expect(isOffered()).toBe(true);
    pass(1);
    expect(saidNow()).toBeNull();
    keep();
    const end = undoBegun();
    pass(MINUTE);
    expect(isOffered()).toBe(true);
    end();
  });

  it("and goes as the page is hidden, but not while it is on its way, nor a Saved that has none", () => {
    draw();
    keep();
    const end = undoBegun();
    hidePage();
    expect(isOffered()).toBe(true);
    end();
    hidePage();
    expect(saidNow()).toBeNull();
    act(() => {
      sayKept("Reach")(null);
    });
    hidePage();
    expect(saidNow()?.words).toBe(EDITING.saved);
  });

  it("so one pressed after a computer's sleep sends nothing, and says why by the row's name", async () => {
    keep();
    const said = saidNow();
    if (said === null) throw new Error("nothing said");
    vi.setSystemTime(Date.now() + MINUTE + 1);
    await act(() => undoes.puts(said));
    expect([back.mock.calls.length, saidNow()?.words, saidNow()?.tone]).toEqual([0, `Reach: ${TOO_LATE}`, "failed"]);
  });
});

describe("the page after an Undo", () => {
  type Read = () => Promise<Answered<string>>;
  const FAILED = { ok: false as const, status: 500, requestId: null };
  const REFUSED = { ok: false as const, status: 403, requestId: null };
  let held: string;
  const loads: Read = () => Promise.resolve({ ok: true, body: held });
  function Loaded({ load }: { load: Read }) {
    const [loaded] = useLoad(load);
    const [typed] = useState("a reply");
    return createElement("p", { id: "one" }, loaded.state === "loaded" ? `${loaded.value}, ${typed}` : loaded.state);
  }
  function Live({ load }: { load: Read }) {
    const { loaded } = useLiveLoad(load, 60_000);
    return createElement("p", { id: "two" }, loaded.state === "loaded" ? loaded.value : loaded.state);
  }
  const shown = () => [at("#one").textContent, at("#two").textContent];
  const open = async (load: Read, live: Read = load) => {
    draw(createElement(Loaded, { key: 1, load }), createElement(Live, { key: 2, load: live }));
    await act(turns);
  };

  it("is read again over an open drawer, before the Undo has ended", async () => {
    held = "new";
    await open(loads);
    const drawer = document.body.appendChild(document.createElement("dialog"));
    drawer.setAttribute("open", "");
    let isOut = false;
    saved({
      undo: () => {
        held = "old";
        return Promise.resolve(null);
      },
    });
    await act(async () => {
      at("[data-messages] button").click();
      isOut = at("[data-messages] button").getAttribute("aria-busy") === "true";
      await turns();
    });
    expect([isOut, ...shown(), saidNow()]).toEqual([false, "old, a reply", "old", null]);
    drawer.remove();
  });

  it.each([
    ["fails", () => Promise.resolve(FAILED)],
    ["breaks", () => Promise.reject(new Error("offline"))],
    ["hangs", () => new Promise<never>(() => undefined)],
  ])("stands as it was where a read %s, which is said and holds nothing after ten seconds", async (_name, then) => {
    let load: Read = loads;
    held = "new";
    await open(() => load());
    // The one read of each page keeps its identity: a page is not opened anew by its test.
    vi.useFakeTimers();
    load = then;
    saved();
    act(() => {
      at("[data-messages] button").click();
    });
    act(dataChanged);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(shown()).toEqual(["new, a reply", "new"]);
    expect([saidNow()?.words, saidNow()?.again !== undefined, saidNow()?.passing]).toEqual([states.failed, true, true]);
    draw(BEGIN[0]?.[1]);
    act(click);
    expect(heard).toHaveBeenCalledOnce();
  });

  it("leaves a list to the search typed meanwhile, and does not ask for the one before it again", async () => {
    const asked: string[] = [];
    const answers: (() => void)[] = [];
    function Searched({ words }: { words: string }) {
      const load = useCallback(
        () =>
          new Promise<Answered<string>>((give) => {
            asked.push(words);
            answers.push(() => {
              give({ ok: true, body: words });
            });
          }),
        [words],
      );
      const { loaded } = useLiveLoad(load, 60_000, words);
      return createElement("p", { id: "one" }, loaded.state === "loaded" ? loaded.value : loaded.state);
    }
    const answerAll = () =>
      act(async () => {
        for (const answer of answers.splice(0)) answer();
        await turns();
      });
    draw(createElement(Searched, { words: "open" }));
    await answerAll();
    const reading = readNow(unread);
    draw(createElement(Searched, { words: "Rohan" }));
    await answerAll();
    await answerAll();
    expect([await reading, asked, at("#one").textContent]).toEqual([true, ["open", "open", "Rohan"], "Rohan"]);
  });

  it("still reads the page beneath a drawer as that closes, where the read after the Undo failed", async () => {
    let load: Read = loads;
    held = "first";
    await open(() => load());
    vi.useFakeTimers();
    const drawer = document.body.appendChild(document.createElement("dialog"));
    drawer.setAttribute("open", "");
    held = "saved";
    act(dataChanged);
    load = () => Promise.resolve(FAILED);
    let isRead = true;
    await act(async () => {
      isRead = await readNow(unread);
    });
    expect([isRead, ...shown()]).toEqual([false, "first, a reply", "first"]);
    load = loads;
    drawer.remove();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(shown()).toEqual(["saved, a reply", "saved"]);
    expect(unread).not.toHaveBeenCalled();
  });

  /** A Save kept in a drawer, then an Undo whose own read fails: as the drawer closes the page is read once more. */
  async function failsBeneathADrawer(ends: () => void): Promise<void> {
    held = "first";
    let load: Read = loads;
    await open(() => load());
    vi.useFakeTimers();
    const drawer = document.body.appendChild(document.createElement("dialog"));
    drawer.setAttribute("open", "");
    held = "saved";
    act(dataChanged);
    load = () => Promise.resolve(FAILED);
    saved({ undo: () => Promise.resolve(tables.unconfirmed) });
    await act(async () => {
      at("[data-messages] button").click();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(saidNow()?.words).toBe(tables.unconfirmed);
    ends();
    drawer.remove();
    await act(() => vi.advanceTimersByTimeAsync(400));
  }

  it("is said not to be read where that last read fails too, until Try again is answered", async () => {
    await failsBeneathADrawer(() => undefined);
    expect([saidNow()?.words, ...shown()]).toEqual([states.failed, "first, a reply", "first"]);
    // It outlasts the clock and a press in a drawer's foot.
    const foot = document.body.appendChild(document.createElement("dialog"));
    foot.append(Object.assign(document.createElement("button"), { type: "submit" }));
    await act(async () => {
      foot.querySelector("button")?.click();
      await vi.advanceTimersByTimeAsync(13_000);
    });
    foot.remove();
    expect(saidNow()?.words).toBe(states.failed);
    const again = () =>
      act(async () => {
        at("[data-messages] button").click();
        await vi.advanceTimersByTimeAsync(400);
      });
    const nth = saidNow()?.nth;
    await again();
    expect([saidNow()?.words, saidNow()?.nth === nth]).toEqual([states.failed, false]);
    act(() => {
      questionPlaced();
    });
    expect(saidNow()).toBeNull();
  });

  it("says nothing over a write taken while it was read, whose own read says what fails", async () => {
    await failsBeneathADrawer(() => {
      act(dataChanged);
    });
    expect([saidNow()?.words, at("#one").textContent]).toEqual([tables.unconfirmed, "failed"]);
  });

  it("says nothing of a last read that a write overtook", async () => {
    held = "first";
    let load: Read = loads;
    await open(() => load());
    vi.useFakeTimers();
    act(dataChanged);
    load = () => Promise.resolve(FAILED);
    await act(() => readNow(unread).then(() => undefined));
    const lose: (() => void)[] = [];
    load = () =>
      new Promise((give) => {
        lose.push(() => {
          give(FAILED);
        });
      });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(lose.length).toBeGreaterThan(0);
    await act(async () => {
      dataChanged();
      for (const each of lose) each();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(unread).not.toHaveBeenCalled();
  });

  it("is said once where the Undo was kept, though the page beneath is tried again", async () => {
    let load: Read = loads;
    await open(() => load());
    vi.useFakeTimers();
    act(dataChanged);
    load = () => Promise.resolve(FAILED);
    saved();
    await act(async () => {
      at("[data-messages] button").click();
      await vi.advanceTimersByTimeAsync(0);
    });
    const first = saidNow();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect([first?.words, saidNow()?.nth]).toEqual([states.failed, first?.nth]);
  });

  it("goes where it may be read no longer, once the drawer over it has closed, and one that never showed asks nothing", async () => {
    held = "first";
    let load: Read = loads;
    const refused = vi.fn(() => Promise.resolve(REFUSED));
    const shows = () => load();
    draw(createElement(Loaded, { key: 3, load: refused }));
    await act(turns);
    vi.useFakeTimers();
    await act(() => readNow(unread).then(() => undefined));
    const asked = refused.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(refused).toHaveBeenCalledTimes(asked);
    draw(createElement(Loaded, { key: 4, load: shows }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    const drawer = document.body.appendChild(document.createElement("dialog"));
    drawer.setAttribute("open", "");
    load = () => Promise.resolve(REFUSED);
    await act(() => readNow(unread).then(() => undefined));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(at("#one").textContent).toBe("first, a reply");
    drawer.remove();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(at("#one").textContent).toBe("failed");
  });

  it("takes a page whose key changed meanwhile for answered, though the read before failed", async () => {
    const answers: ((answer: Answered<string>) => void)[] = [];
    function Keyed({ of }: { of: string }) {
      const load = useCallback((): Promise<Answered<string>> => {
        return new Promise((give) => answers.push(give));
      }, [of]);
      const [loaded] = useLoad(load, of);
      return createElement("p", { id: "one" }, loaded.state === "loaded" ? loaded.value : loaded.state);
    }
    const answer = (nth: number, said: Answered<string>) =>
      act(async () => {
        answers[nth]?.(said);
        await turns();
      });
    draw(createElement(Keyed, { of: "a" }));
    await answer(0, { ok: true, body: "a" });
    const reading = readNow(unread);
    draw(createElement(Keyed, { of: "b" }));
    await answer(2, { ok: true, body: "b" });
    await answer(1, FAILED);
    expect([await reading, at("#one").textContent]).toEqual([true, "b"]);
  });

  const breaks = () => {
    throw new Error("broken");
  };
  it.each([
    ["breaks as it is called", breaks],
    ["breaks once sent", () => Promise.reject(new Error("broken"))],
  ])("is read again, and the Undo said to be lost, where one %s", async (_name, put) => {
    held = "new";
    await open(loads);
    held = "old";
    saved({ undo: put });
    await act(async () => {
      at("[data-messages] button").click();
      await turns();
    });
    expect([...shown(), saidNow()?.words]).toEqual(["old, a reply", "old", tables.unconfirmed]);
    expect(document.querySelector("[data-messages] [aria-busy=true]")).toBeNull();
    draw(BEGIN[0]?.[1]);
    act(click);
    expect(heard).toHaveBeenCalledOnce();
  });

  it("takes a refusal, and a page that had failed already, for an answer", async () => {
    held = "new";
    let first: Answered<string> = { ok: true, body: held };
    const refuses = () => Promise.resolve(first);
    const fails = () => Promise.resolve(FAILED);
    await open(refuses, fails);
    first = REFUSED;
    let isRead = false;
    await act(async () => {
      isRead = await readNow(unread);
    });
    expect([isRead, ...shown()]).toEqual([true, "new, a reply", "failed"]);
  });
});
