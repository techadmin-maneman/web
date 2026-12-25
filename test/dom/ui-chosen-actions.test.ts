// Rows chosen and acted on together (packages/ui/ChosenActions.tsx, ADR 0392): each action reaches the rows it can and
// names them first, and is sent row by row; what is refused stays chosen, with why; out of reach stops the run; and a
// row changed meanwhile reads the page again, which nothing else does until the run is over. The keyboard is never left at the top of the page.

import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ChooseHead,
  ChooseRow,
  ChosenActions,
  deletingChosen,
  useChoosing,
  useChoosingRows,
  type ChosenAction,
} from "../../packages/ui/ChosenActions.tsx";
import { Messages } from "../../packages/ui/Messages.tsx";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { changed, tables } from "../../packages/ui/words.ts";
import { answered, renderHook, settled } from "./render-hook.ts";

interface Code {
  readonly name: string;
  readonly used: boolean;
  /** Neither deleted nor switched off, so it has no box. */
  readonly kept?: boolean;
}

const CODES: readonly Code[] = [
  { name: "TEST1", used: false },
  { name: "TYPO10", used: false },
  { name: "DIWALI", used: true },
  { name: "STAFF", used: false, kept: true },
];

const GONE = changed("That code has already gone.");
const refusal = (code: string) =>
  ({ gone: GONE, offline: "You are offline." })[code] ?? "That code could not be deleted.";

/** Each row's answer, taken in turn as it is sent; done where none is given. */
let answers: Record<string, string>;
/** Where set, what a row is sent to waits on this, then refuses with the code it gives. */
let waits: Promise<string> | null;
let sent: string[];
let notes: (string | null)[];
let page: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function Codes() {
  const [codes, setCodes] = useState(CODES);
  const act = (does: string, reaches: (code: Code) => boolean): ChosenAction<Code> => ({
    ...deletingChosen((code: Code) => code.name),
    open: does,
    reaches: (code) => code.kept !== true && reaches(code),
    send: ({ name }) => {
      sent.push(`${does} ${name}`);
      if (waits !== null) return waits.then((code) => ({ ok: false, code }));
      const code = answers[name];
      return Promise.resolve(code === undefined ? { ok: true } : { ok: false, code });
    },
    refusal,
    onDone: (done) => {
      setCodes((all) => all.filter((code) => !done.includes(code)));
    },
  });
  const choosing = useChoosing(codes, (code) => code.name, [
    act("Delete", (code) => !code.used),
    act("Switch off", (code) => code.used),
  ]);
  return createElement(
    "div",
    null,
    createElement(ChosenActions<Code>, { choosing }),
    createElement(
      "table",
      null,
      createElement("thead", null, createElement("tr", null, createElement(ChooseHead<Code>, { choosing }))),
      createElement(
        "tbody",
        null,
        codes.map((row) =>
          createElement("tr", { key: row.name }, createElement(ChooseRow<Code>, { choosing, row, name: row.name })),
        ),
      ),
    ),
  );
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  answers = {};
  waits = null;
  sent = [];
  notes = [];
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(
        PageRefresh,
        { value: (note: string | null) => void notes.push(note) },
        createElement(Codes),
        createElement(Messages),
      ),
    );
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const boxes = () => [...page.querySelectorAll<HTMLInputElement>("tbody input")];
const ticked = () =>
  boxes()
    .filter((box) => box.checked)
    .map((box) => box.getAttribute("aria-label"));
const box = (label: string) => page.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
const button = (name: string) =>
  [...page.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);

function press(target: HTMLElement | null | undefined): void {
  if (target === null || target === undefined) throw new Error("nothing to press");
  act(() => {
    target.focus();
    target.click();
  });
}

/** Asks with the bar's button, then answers its question yes. */
async function send(opens: string, does: string): Promise<void> {
  press(button(opens));
  press(button(does));
  await answered();
  await answered();
}

describe("rows chosen together", () => {
  it("gives a box to each row an action reaches, and the head's box takes them all", () => {
    expect(boxes().map((each) => each.getAttribute("aria-label"))).toEqual([
      "Choose TEST1",
      "Choose TYPO10",
      "Choose DIWALI",
    ]);
    press(box("Choose every row shown"));
    expect(page.textContent).toContain("3 chosen");
    expect(button("Delete 2")).toBeDefined();
    expect(button("Switch off 1")).toBeDefined();
  });

  it("names the rows it reaches before any is sent, and Cancel sends none", () => {
    press(box("Choose every row shown"));
    press(button("Delete 2"));
    expect(page.textContent).toContain("Delete TEST1 and TYPO10?");
    press(button("Cancel"));
    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(button("Delete 2"));
  });

  it("sends each in turn, says how many, and keeps those another action reaches chosen", async () => {
    press(box("Choose every row shown"));
    await send("Delete 2", "Delete");
    expect(sent).toEqual(["Delete TEST1", "Delete TYPO10"]);
    expect(document.body.textContent).toContain("2 deleted.");
    expect(ticked()).toEqual(["Choose DIWALI"]);
    // Its own button has gone, and the bar stays: the keyboard is beside it, not at the top of the page.
    expect(button("Delete 2")).toBeUndefined();
    expect(document.activeElement).not.toBe(document.body);
    expect(page.contains(document.activeElement)).toBe(true);
  });

  it("keeps the keyboard by the table once the whole bar goes", async () => {
    press(box("Choose TEST1"));
    await send("Delete 1", "Delete");
    expect(page.textContent).not.toContain("chosen");
    expect(document.activeElement).not.toBe(document.body);
    expect(page.contains(document.activeElement)).toBe(true);
  });

  it("keeps a refused row chosen and says why, and goes on to the next", async () => {
    answers = { TEST1: "in_use" };
    press(box("Choose TEST1"));
    press(box("Choose TYPO10"));
    await send("Delete 2", "Delete");
    expect(sent).toEqual(["Delete TEST1", "Delete TYPO10"]);
    expect(page.textContent).toContain("1 deleted. 1 not deleted. That code could not be deleted.");
    expect(ticked()).toEqual(["Choose TEST1"]);

    // Sent again, and taken: what was said of it goes.
    answers = {};
    await send("Delete 1", "Delete");
    expect(page.textContent).not.toContain("not deleted");
    expect(ticked()).toEqual([]);
  });

  it("lets what was said go with the rows it was said of", async () => {
    answers = { TEST1: "in_use" };
    press(box("Choose TEST1"));
    await send("Delete 1", "Delete");
    expect(page.textContent).toContain("1 not deleted.");
    press(button("Clear"));
    expect(page.textContent).not.toContain("not deleted");
  });

  it("says a refusal that comes after the rows were let go, once", async () => {
    let answer: (code: string) => void = () => undefined;
    waits = new Promise((resolve) => {
      answer = resolve;
    });
    press(box("Choose TEST1"));
    press(button("Delete 1"));
    press(button("Delete"));
    press(button("Clear"));
    expect(ticked()).toEqual([]);
    answer("in_use");
    await answered();
    await answered();
    const said = document.querySelector("[data-messages] [role=alert]");
    expect(said?.textContent).toBe("1 not deleted. That code could not be deleted.");
    // Not again, as another row is chosen and let go.
    press(box("Choose TYPO10"));
    expect(page.textContent).not.toContain("not deleted");
  });

  it("stops where the API is out of reach, the rows after it still chosen", async () => {
    answers = { TEST1: "offline" };
    press(box("Choose TEST1"));
    press(box("Choose TYPO10"));
    await send("Delete 2", "Delete");
    expect(sent).toEqual(["Delete TEST1"]);
    expect(page.textContent).toContain("2 not deleted. You are offline.");
    expect(ticked()).toEqual(["Choose TEST1", "Choose TYPO10"]);
  });

  it("reads the page again where it went out of reach part way, with what was done said above it", async () => {
    answers = { TYPO10: "offline" };
    press(box("Choose TEST1"));
    press(box("Choose TYPO10"));
    await send("Delete 2", "Delete");
    expect(sent).toEqual(["Delete TEST1", "Delete TYPO10"]);
    expect(notes).toEqual(["1 deleted. 1 not deleted. You are offline."]);
  });

  // Counted as not deleted, it read as kept, when it may have gone.
  it("counts a row whose answer never came as neither deleted nor not", async () => {
    answers = { TYPO10: "unconfirmed" };
    press(box("Choose every row shown"));
    await send("Delete 2", "Delete");
    expect(notes).toEqual([`1 deleted. ${tables.unconfirmed}`]);
  });

  it("says which were not sent after one whose answer never came", async () => {
    answers = { TEST1: "unconfirmed" };
    press(box("Choose TEST1"));
    press(box("Choose TYPO10"));
    await send("Delete 2", "Delete");
    expect(sent).toEqual(["Delete TEST1"]);
    expect(page.textContent).toContain(`1 not deleted. ${tables.unconfirmed}`);
    expect(ticked()).toEqual(["Choose TEST1", "Choose TYPO10"]);
  });

  describe("while the rows are sent", () => {
    const read = vi.fn(() => Promise.resolve({ ok: true as const, body: "codes" }));
    let letGo: (code: string) => void = () => undefined;
    let elsewhere: ReturnType<typeof renderHook>;
    beforeEach(async () => {
      vi.useFakeTimers();
      read.mockClear();
      elsewhere = renderHook(() => useLoad(read));
      await settled();
      waits = new Promise((resolve) => {
        letGo = resolve;
      });
      press(box("Choose TEST1"));
      press(button("Delete 1"));
      press(button("Delete"));
      dataChanged();
    });
    afterEach(() => {
      elsewhere.unmount();
      vi.useRealTimers();
    });
    const wait = () => act(() => vi.advanceTimersByTimeAsync(1000));

    it("reads nothing again until the last has answered", async () => {
      await wait();
      expect(read).toHaveBeenCalledTimes(1);
      letGo("in_use");
      await wait();
      expect(read).toHaveBeenCalledTimes(2);
    });

    it("holds no other page's read once its own has closed, an answer still to come", async () => {
      act(() => {
        root.render(null);
      });
      await wait();
      expect(read).toHaveBeenCalledTimes(2);
    });
  });

  it("says Deleting on the button pressed alone, while the rows are sent", async () => {
    let answer: (code: string) => void = () => undefined;
    waits = new Promise((resolve) => {
      answer = resolve;
    });
    press(box("Choose every row shown"));
    press(button("Delete 2"));
    press(button("Delete"));
    expect(button("Deleting…")).toBeDefined();
    expect(button("Delete 2")).toBeUndefined();
    expect(button("Switch off 1")).toBeDefined();
    answer("in_use");
    await answered();
    await answered();
    expect(button("Deleting…")).toBeUndefined();
    expect(button("Delete 2")).toBeDefined();
  });

  it("keeps another action's question open, its yes waiting, while the rows are sent", async () => {
    let answer: (code: string) => void = () => undefined;
    waits = new Promise((resolve) => {
      answer = resolve;
    });
    press(box("Choose every row shown"));
    press(button("Switch off 1"));
    press(button("Delete 2"));
    press(button("Delete"));
    press(button("Switch off"));
    expect(button("Switch off")?.getAttribute("aria-disabled")).toBe("true");
    expect(sent.some((each) => each.startsWith("Switch off"))).toBe(false);
    answer("in_use");
    await answered();
    await answered();
    expect(button("Switch off")?.getAttribute("aria-disabled")).toBeNull();
  });

  it("offers no box over the rows once none is left to choose", async () => {
    press(box("Choose every row shown"));
    await send("Delete 2", "Delete");
    expect(box("Choose every row shown")?.disabled).toBe(false);
    await send("Switch off 1", "Switch off");
    expect(boxes()).toHaveLength(0);
    expect(box("Choose every row shown")?.disabled).toBe(true);
    expect(box("Choose every row shown")?.checked).toBe(false);
  });

  it("reads the page again where a row had changed, with what was done", async () => {
    answers = { TYPO10: "gone" };
    press(box("Choose TEST1"));
    press(box("Choose TYPO10"));
    await send("Delete 2", "Delete");
    expect(notes).toEqual([`1 deleted. 1 not deleted. ${GONE}`]);
  });
});

describe("rows chosen for the page's own use", () => {
  const nameOf = (code: Code) => code.name;

  it("chooses those named as the table opens, and gives the rest a box where they may be chosen", () => {
    const hook = renderHook(() => useChoosingRows(CODES, nameOf, (code) => code.kept !== true, ["TYPO10"]));
    const { chosen, reached, columns, may } = hook.current();
    expect(chosen.map(nameOf)).toEqual(["TYPO10"]);
    expect([reached, columns]).toEqual([3, 1]);
    expect(CODES.filter(may).map(nameOf)).toEqual(["TEST1", "TYPO10", "DIWALI"]);
    hook.unmount();
  });

  it("draws no box, and no column for one, where nothing may be chosen", () => {
    const hook = renderHook(() => useChoosingRows(CODES, nameOf, null));
    const { chosen, reached, columns, may } = hook.current();
    expect(chosen).toEqual([]);
    expect([reached, columns]).toEqual([0, 0]);
    expect(CODES.some(may)).toBe(false);
    hook.unmount();
  });
});
