// The shared parts the technician redesign added (docs/decisions/0239-technician-light-look.md): the stepper, a
// visit's step bar and progress line, the action bar's helper line, a section's head, a problem card and a radio's
// second line, each as a screen reader and a tap meet it.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionBar } from "../../packages/ui/ActionBar.tsx";
import { Radio } from "../../packages/ui/Field.tsx";
import { ProblemCard } from "../../packages/ui/ProblemCard.tsx";
import { ProgressLine, StepProgress, stepStates } from "../../packages/ui/Progress.tsx";
import { SectionHead } from "../../packages/ui/SectionHead.tsx";
import { StepMark, type MarkState } from "../../packages/ui/StepMark.tsx";
import { Stepper, stepped } from "../../packages/ui/Stepper.tsx";

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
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

function Counted({ start, max }: { start: number; max: number }) {
  const [count, setCount] = useState(start);
  return createElement(Stepper, {
    value: count,
    onChange: setCount,
    step: 2,
    max,
    lessLabel: "Two fewer tape strips",
    moreLabel: "Two more tape strips",
    said: `Tape strips, ${String(count)}`,
  });
}

const key = (label: string) => page.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const press = (label: string) => {
  act(() => {
    key(label)?.click();
  });
};

describe("the stepper", () => {
  it("moves a step at a time, and stops at nought and at its most", () => {
    act(() => {
      root.render(createElement(Counted, { start: 2, max: 5 }));
    });
    press("Two more tape strips");
    expect(page.textContent).toContain("Tape strips, 4");
    press("Two more tape strips");
    expect(page.textContent).toContain("Tape strips, 5");
    expect(key("Two more tape strips")?.getAttribute("aria-disabled")).toBe("true");
    press("Two fewer tape strips");
    press("Two fewer tape strips");
    press("Two fewer tape strips");
    expect(page.textContent).toContain("Tape strips, 0");
    expect(key("Two fewer tape strips")?.getAttribute("aria-disabled")).toBe("true");
  });

  it("says the count to a screen reader, and names each key by it", () => {
    act(() => {
      root.render(createElement(Counted, { start: 3, max: 10 }));
    });
    const said = page.querySelector('[role="status"]');
    expect(said?.textContent).toBe("Tape strips, 3");
    expect(key("Two more tape strips")?.getAttribute("aria-describedby")).toBe(said?.id);
  });

  it("keeps a step within its bounds", () => {
    expect(stepped(9, 1, { step: 2, min: 0, max: 10 })).toBe(10);
    expect(stepped(1, -1, { step: 2, min: 0, max: 10 })).toBe(0);
  });

  it("lands on the step's own figures", () => {
    expect(stepped(12, 1, { step: 5, min: 0, max: 999 })).toBe(15);
    expect(stepped(12, -1, { step: 5, min: 0, max: 999 })).toBe(10);
  });

  it("moves nothing when pressed at or past its limit, so plus never lowers a count above the most", () => {
    expect(stepped(7, 1, { step: 1, min: 0, max: 5 })).toBe(7);
    expect(stepped(7, -1, { step: 1, min: 0, max: 5 })).toBe(5);
    expect(stepped(-1, -1, { step: 1, min: 0, max: 5 })).toBe(-1);
    act(() => {
      root.render(createElement(Counted, { start: 7, max: 5 }));
    });
    press("Two more tape strips");
    expect(page.textContent).toContain("Tape strips, 7");
    expect(key("Two more tape strips")?.getAttribute("aria-disabled")).toBe("true");
  });
});

describe("a key held down", () => {
  const down = (label: string) => {
    act(() => {
      key(label)?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
    });
  };
  /** The clock on by `ms`, the page drawn again after each step, as it is between two of them. */
  const wait = (ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      act(() => {
        vi.advanceTimersByTime(Math.min(20, end - Date.now()));
      });
    }
  };
  /** The key let go: the browser says so, then sends the press itself. */
  const letGo = (label: string) => {
    act(() => {
      key(label)?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      key(label)?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
  };
  const more = "Two more tape strips";
  const said = () => page.querySelector('[role="status"]')?.textContent;

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const start = (max: number) => {
    act(() => {
      root.render(createElement(Counted, { start: 0, max }));
    });
  };

  it("steps again after 400 ms and every 120 ms after, and letting go adds nothing", () => {
    start(100);
    down(more);
    wait(399);
    expect(said()).toBe("Tape strips, 0");
    wait(1);
    expect(said()).toBe("Tape strips, 2");
    wait(240);
    expect(said()).toBe("Tape strips, 6");
    letGo(more);
    wait(2000);
    expect(said()).toBe("Tape strips, 6");
  });

  it("stops at its limit", () => {
    start(5);
    down(more);
    wait(5000);
    expect(said()).toBe("Tape strips, 5");
    letGo(more);
    expect(said()).toBe("Tape strips, 5");
  });

  it("counts a short press once", () => {
    start(100);
    down(more);
    wait(100);
    letGo(more);
    wait(2000);
    expect(said()).toBe("Tape strips, 2");
  });

  it.each([
    ["the pointer leaves it", () => key(more)?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }))],
    [
      "the browser takes the press",
      () => key(more)?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true })),
    ],
    ["the window is left", () => window.dispatchEvent(new Event("blur"))],
    ["the page is hidden, as by a call", () => document.dispatchEvent(new Event("visibilitychange"))],
  ])("stops when %s", (_, away) => {
    start(100);
    down(more);
    wait(400);
    act(() => {
      away();
    });
    wait(5000);
    expect(said()).toBe("Tape strips, 2");
  });

  it("is a press again after a hold that ended elsewhere, and from the keyboard", () => {
    start(100);
    down(more);
    wait(400);
    act(() => {
      key(more)?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
    });
    press(more);
    expect(said()).toBe("Tape strips, 4");
    down(more);
    letGo(more);
    expect(said()).toBe("Tape strips, 6");
  });
});

describe("a count typed as well as stepped", () => {
  const heard: number[] = [];
  function Typed({ start }: { start: number }) {
    const [count, setCount] = useState(start);
    return createElement(Stepper, {
      value: count,
      onChange: setCount,
      onType: (value: number) => {
        heard.push(value);
        setCount(value);
      },
      typeLabel: "Type how many",
      min: 1,
      max: 20,
      lessLabel: "One fewer",
      moreLabel: "One more",
      said: `Tape strips, ${String(count)}`,
    });
  }
  const box = () => page.querySelector<HTMLInputElement>('input[aria-label="Type how many"]');
  const type = (words: string, end: string) => {
    press("Type how many");
    act(() => {
      const input = box();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, words);
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      if (end === "leave") box()?.blur();
      else box()?.dispatchEvent(new KeyboardEvent("keydown", { key: end, bubbles: true, cancelable: true }));
    });
  };

  beforeEach(() => {
    heard.length = 0;
    act(() => {
      root.render(createElement(Typed, { start: 4 }));
    });
  });

  it.each([
    ["12", "Enter", [12]],
    ["12", "leave", [12]],
    ["400", "Enter", [20]],
    ["0", "Enter", [1]],
    ["-3", "leave", [1]],
    ["007", "Enter", [7]],
    ["", "Enter", []],
    ["4", "Enter", []],
    ["12", "Escape", []],
  ])("takes “%s” ended with %s as %j, once and in bounds", (typed, end, sent) => {
    type(typed, end);
    expect(heard).toEqual(sent);
    expect(box()).toBeNull();
    expect(key("Type how many")?.textContent).toBe(String(sent[0] ?? 4));
  });

  it("gives the keyboard back to the figure after Enter", () => {
    type("12", "Enter");
    expect(document.activeElement).toBe(key("Type how many"));
  });
});

describe("a visit's step bar", () => {
  it("marks the steps before the one under way done, and the rest to do", () => {
    expect(stepStates(5, 2)).toEqual(["done", "done", "current", "todo", "todo"]);
    expect(stepStates(3, 3)).toEqual(["done", "done", "done"]);
  });

  it("draws a segment per step, hidden from a screen reader", () => {
    act(() => {
      root.render(createElement(StepProgress, { steps: stepStates(4, 1) }));
    });
    const bar = page.firstElementChild;
    expect(bar?.getAttribute("aria-hidden")).toBe("true");
    expect([...(bar?.children ?? [])].map((segment) => segment.getAttribute("data-state"))).toEqual([
      "done",
      "current",
      "todo",
      "todo",
    ]);
  });
});

const draw = (element: ReturnType<typeof createElement>) => {
  act(() => {
    root.render(element);
  });
};

describe("the action bar", () => {
  it("puts the line that says what is missing above the button, and describes the button by it", () => {
    draw(
      createElement(ActionBar, {
        helper: "2 left",
        children: (helperId: string | undefined) =>
          createElement("button", { type: "button", disabled: true, "aria-describedby": helperId }, "Next"),
      }),
    );
    const helper = page.querySelector("p");
    expect(helper?.textContent).toBe("2 left");
    expect(page.querySelector("button")?.getAttribute("aria-describedby")).toBe(helper?.id);
  });

  it("draws no line, and describes nothing, once nothing is missing", () => {
    for (const helper of [false, "", null, undefined]) {
      draw(
        createElement(ActionBar, {
          helper,
          children: (helperId: string | undefined) =>
            createElement("button", { type: "button", "aria-describedby": helperId }, "Next"),
        }),
      );
      expect(page.querySelector("p")).toBeNull();
      expect(page.querySelector("button")?.hasAttribute("aria-describedby")).toBe(false);
    }
  });
});

describe("a section's head", () => {
  it("is a heading at the level asked, with what stands at the line's end", () => {
    draw(
      createElement(SectionHead, {
        title: "Later today",
        level: 3,
        size: "card",
        end: "Day view",
        id: "later",
      }),
    );
    const heading = page.querySelector("h3");
    expect(heading?.textContent).toBe("Later today");
    expect(heading?.id).toBe("later");
    expect(page.textContent).toContain("Day view");
  });
});

describe("a problem card", () => {
  it("is a button where a tap opens what is wrong", () => {
    let opened = 0;
    draw(createElement(ProblemCard, { title: "2 photos not sent", onOpen: () => (opened += 1) }, "Open Waiting."));
    act(() => {
      page.querySelector("button")?.click();
    });
    expect(opened).toBe(1);
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  it("is said at once only when it answers what was just done", () => {
    draw(createElement(ProblemCard, { title: "Ops couldn’t accept this step" }, "Fix it and tap Next."));
    expect(page.querySelector('[role="alert"]')).toBeNull();
    draw(createElement(ProblemCard, { title: "Ops couldn’t accept this step", live: true }, "Fix it and tap Next."));
    expect(page.querySelector('[role="alert"]')?.textContent).toContain("Fix it and tap Next.");
  });
});

describe("a progress line", () => {
  const filled = () => page.querySelector<HTMLElement>("[class*=fill]")?.style.getPropertyValue("--local-at");

  it("fills to its share, kept between none and all, hidden from a screen reader", () => {
    for (const [value, shown] of [
      [0.5, "50%"],
      [-1, "0%"],
      [3, "100%"],
    ] as const) {
      draw(createElement(ProgressLine, { value }));
      expect(filled()).toBe(shown);
      expect(page.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("has its words read once, the line itself staying unread", () => {
    const words = "Step 2 of 4";
    for (const line of [
      createElement(ProgressLine, { value: 0.5, words }),
      createElement(StepProgress, { steps: stepStates(4, 1), words }),
    ]) {
      draw(line);
      expect(page.textContent).toBe(words);
      expect(page.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
      expect(page.querySelector('[aria-hidden="true"]')?.textContent).toBe("");
    }
  });

  it("says how far itself where nothing on the screen does", () => {
    draw(createElement(ProgressLine, { value: 0.4, said: { label: "Before photos", text: "2 of 5 sent" } }));
    const line = page.querySelector('[role="progressbar"]');
    expect(line?.getAttribute("aria-label")).toBe("Before photos");
    expect(line?.getAttribute("aria-valuetext")).toBe("2 of 5 sent");
    expect(line?.getAttribute("aria-hidden")).toBeNull();
  });
});

describe("a step's mark", () => {
  const drawnIn = () => page.querySelector("[class*=drawnIn] svg") !== null;
  const mark = (state: MarkState, n?: number) => {
    draw(createElement(StepMark, n === undefined ? { state } : { state, n }));
  };

  it("draws its tick in as a step is done, and whole where it was done already", () => {
    mark("done");
    expect(page.querySelector("svg")).not.toBeNull();
    expect(drawnIn()).toBe(false);
    mark("fix");
    expect(page.textContent).toBe("!");
    mark("done");
    expect(drawnIn()).toBe(true);
  });

  it("numbers a step to do, and no other", () => {
    mark("todo", 12);
    expect(page.textContent).toBe("12");
    mark("now", 12);
    expect(page.textContent).toBe("");
  });
});

describe("a radio's second line", () => {
  it("is part of the radio's name, beneath its words", () => {
    draw(createElement(Radio, { name: "fit", label: "Yes", detail: "Ops book the fit", readOnly: true }));
    const radio = page.querySelector<HTMLInputElement>('input[type="radio"]');
    expect(radio?.labels?.[0]?.textContent).toBe("YesOps book the fit");
  });
});
