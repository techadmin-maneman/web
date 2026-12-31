// What a press on Next with a label missing or refused marks, focuses and reads out (apps/tech/src/steps/PieceScan.tsx),
// in random orders of what a technician may do at the scanner: one mark, on the control that mends it, told by whatever
// the page says of the code. The camera is a stand-in, and the check of a code answers when the run says so.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMissing } from "../../packages/ui/useMissing.ts";
import { steps } from "../../apps/tech/src/content.ts";

const copy = steps.piece;
const camera: { isRefused: boolean; read: (text: string) => void } = { isRefused: false, read: () => undefined };

vi.mock("@maneman/ui/QrCamera", () => ({
  QrCamera: (props: { readonly onRead: (text: string) => void; readonly takes?: (text: string) => boolean }) => {
    camera.read = (text) => {
      if (props.takes?.(text) ?? true) props.onRead(text);
    };
    return camera.isRefused ? createElement("button", { type: "button" }, "Try again") : null;
  },
}));

const { Scanner } = await import("../../apps/tech/src/steps/PieceScan.tsx");
const { NOT_LOOKED } = await import("../../apps/tech/src/steps/PieceFields.tsx");
const { isLabel } = await import("../../apps/tech/src/steps/label.ts");

type Looked = Parameters<typeof Scanner>[0]["looked"];

const EXPIRED = "MM-STD-5120-A";
const UNKNOWN = "MM-STD-7193-C";
const ANOTHERS = "MM-STD-9999-Z";
const NO_LABEL = "MM-STD-71";
const CODES = [EXPIRED, UNKNOWN, ANOTHERS, NO_LABEL];
const answerTo = (code: string): Looked =>
  code === ANOTHERS || code === EXPIRED
    ? ({ state: "found", found: { belongs_to_this_job: code === EXPIRED } } as Looked)
    : { state: "unknown" };

/** The step as the run sees it: whether a press has found the label missing, and the check's answer to come. */
const step: { isMissed: boolean; code: string; answer: (isOnline: boolean) => void } = {
  isMissed: false,
  code: "",
  answer: () => undefined,
};

function Step() {
  const [code, setCode] = useState("");
  const [looked, setLooked] = useState<Looked>(NOT_LOOKED);
  // The code a check under way is of: an answer for one replaced since is dropped, and the one in hand checked next.
  const [checked, setChecked] = useState<string | null>(null);
  const looking = checked !== null;
  // No code here may be fitted, but with no signal one that has not expired goes on as typed.
  const missing = useMissing({ label: looked.state === "offline" && code !== EXPIRED ? null : "" });
  step.isMissed = missing.at("label") !== null;
  step.code = code;
  step.answer = (isOnline) => {
    if (!looking) return;
    setChecked(checked !== code && isLabel(code) ? code : null);
    if (checked === code) setLooked(isOnline ? answerTo(code) : { state: "offline" });
  };
  return createElement(
    "div",
    null,
    createElement(Scanner, {
      code,
      looked,
      looking,
      warning: code === EXPIRED ? copy.expired : null,
      isFollowed: false,
      isMissed: step.isMissed,
      cannotFit: null,
      onCode: (next: string) => {
        setCode(next);
        setLooked(NOT_LOOKED);
        if (isLabel(next) && !looking) setChecked(next);
      },
      onLook: () => {
        setChecked(code);
      },
    }),
    createElement("button", { type: "button", id: "next", onClick: missing.press(() => undefined) }, "Next"),
  );
}

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

let page: HTMLDivElement;
let root: Root;
const shown: Element[] = [];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(Element.prototype, "scrollIntoView", function (this: Element) {
    shown.push(this);
  });
  page = document.createElement("div");
  document.body.append(page);
});

afterEach(() => {
  page.remove();
});

const typeButton = () => [...page.querySelectorAll("button")].find((each) => each.textContent.trim() === copy.typeCode);

function typeIn(text: string): void {
  const box = page.querySelector("input");
  if (box === null) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, text);
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

const linesOf = (control: Element) =>
  (control.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id))
    .filter((line) => line !== null);

/** What the page says of the code. A check still under way as a code that is no label came in is of the code before. */
const saidOf = () =>
  [...page.querySelectorAll('[role="alert"], [role="status"], span[id$="-point"]')].filter(
    (line) => line.textContent !== "" && !(step.code === NO_LABEL && line.textContent === copy.checking),
  );

function check(pressed: boolean, when: string): void {
  const box = page.querySelector("input");
  const marks = [...page.querySelectorAll('[data-missing], input[aria-invalid="true"]')];
  const asksToPoint = saidOf().some((line) => line.textContent === copy.pointAt);
  if (!step.isMissed) {
    expect(marks, when).toEqual(step.code === NO_LABEL ? [box] : []);
    expect(asksToPoint, when).toBe(false);
    return;
  }
  const control = box ?? typeButton();
  if (control === undefined) throw new Error(`no control ${when}`);
  expect(marks.length, `one mark ${when}`).toBe(1);
  expect(marks[0]?.contains(control), `on the open box, else Type the code ${when}`).toBe(true);
  expect(asksToPoint, `asked to point ${when}`).toBe(step.code === "");
  expect(new Set(linesOf(control)), `told by all that is said ${when}`).toEqual(new Set(saidOf()));
  expect(linesOf(control).length, `told by something ${when}`).toBeGreaterThan(0);
  if (!pressed) return;
  expect(document.activeElement, `focused ${when}`).toBe(control);
  for (const line of linesOf(control)) expect(shown, `shown ${when}`).toContain(line);
}

it("marks one control, the one that mends the label, and tells it why, whatever came before", () => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const next = numbers(seed);
    const pick = () => CODES[Math.floor(next() * CODES.length)] ?? EXPIRED;
    const events: Record<string, () => void> = {
      read: () => {
        camera.read(pick());
      },
      "type the code": () => typeButton()?.click(),
      typed: () => {
        typeIn(pick());
      },
      emptied: () => {
        typeIn("");
      },
      answered: () => {
        step.answer(true);
      },
      "no signal": () => {
        step.answer(false);
      },
      "check again": () =>
        [...page.querySelectorAll("button")].find((each) => each.textContent.trim() === copy.checkAgain)?.click(),
      Next: () => page.querySelector<HTMLElement>("#next")?.click(),
    };
    camera.isRefused = next() < 0.3;
    root = createRoot(page);
    act(() => {
      root.render(createElement(Step));
    });
    const done: string[] = [];
    for (let at = 0; at < 30; at += 1) {
      const names = [...Object.keys(events), "Next", "Next"];
      const name = names[Math.floor(next() * names.length)] ?? "Next";
      shown.length = 0;
      act(() => {
        events[name]?.();
      });
      done.push(name);
      check(name === "Next", `after seed ${String(seed)}: ${done.join(", ")}`);
    }
    act(() => {
      root.unmount();
    });
  }
});
