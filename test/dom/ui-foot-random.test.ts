// Who has a drawer's foot (packages/ui/drawer-inside.tsx) in random orders of bars that come, go and change places, of a
// question asked and answered, and of forms refused: the question has it, else the last bar to come, else the drawer's own
// actions; no two are in view; each bar's button sends the form it is written in; and a refusal is brought into view once.

import { act, createElement, Fragment, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ActionBar } from "../../packages/ui/ActionBar.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DrawerFoot } from "../../packages/ui/drawer-inside.tsx";
import { Refusal } from "../../packages/ui/Refusal.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const SEEDS = 40;
const STEPS = 40;
const NAMES = ["Approve", "Reject", "Send", "Withdraw"] as const;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Whether each bar was in view in its own first drawing, when it may be given the keyboard. */
const cameInView: boolean[] = [];

function Form({ name, refusals }: { readonly name: string; readonly refusals: number }) {
  const act = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cameInView.push(act.current?.closest("[hidden]") === null);
  }, []);
  return createElement(
    "form",
    { "data-name": name },
    refusals > 0 && createElement(Refusal, { key: refusals, said: "Not saved. Try again." }),
    createElement(ActionBar, { key: "bar", children: createElement("button", { ref: act, type: "submit" }, name) }),
  );
}

function Question() {
  const stand = useContext(DrawerFoot)?.stand;
  useLayoutEffect(() => stand?.(createElement("button", { type: "button" }, "No")), [stand]);
  return null;
}

type Bar = { readonly name: string; readonly refusals: number };

const footer = () => document.querySelector("dialog [data-panel-foot]");
const inView = () =>
  [...(footer()?.querySelectorAll("button") ?? [])]
    .filter((each) => each.closest("[hidden]") === null)
    .map((each) => each.textContent);

afterEach(() => {
  vi.restoreAllMocks();
});

it.each(Array.from({ length: SEEDS }, (_, seed) => seed))("gives the foot to one at a time, seed %i", (seed) => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  const seen = vi.fn();
  HTMLElement.prototype.scrollIntoView = seen;
  cameInView.length = 0;
  const next = numbers(seed);
  const oneOf = <Each>(list: readonly Each[]) => list[Math.floor(next() * list.length)];
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  // The bars by when they came, which is not the order they are written in.
  let bars: readonly Bar[] = [];
  let isAsked = false;
  const draw = () => {
    act(() => {
      root.render(
        createElement(Drawer, {
          title: "A visit",
          onClose: () => undefined,
          foot: createElement("button", { type: "button" }, "Snooze"),
          children: createElement(
            Fragment,
            null,
            NAMES.map((name) => {
              const bar = bars.find((each) => each.name === name);
              return bar !== undefined && createElement(Form, { key: name, ...bar });
            }),
            isAsked && createElement(Question, { key: "question" }),
          ),
        }),
      );
    });
  };
  draw();
  const done: string[] = [];
  for (let step = 0; step < STEPS; step += 1) {
    const [came, scrolled] = [cameInView.length, seen.mock.calls.length];
    const away = NAMES.filter((name) => !bars.some((each) => each.name === name));
    const [goes, comes] = [oneOf(bars)?.name, oneOf(away)];
    const what = oneOf(["come", "go", "swap", "ask", "refuse", "again"] as const);
    const isCome = comes !== undefined && (what === "come" || (what === "swap" && goes !== undefined));
    const isRefused = what === "refuse" && goes !== undefined;
    if (what === "go" || what === "swap")
      bars = bars.filter((each) => each.name !== goes || (what === "swap" && !isCome));
    if (isCome) bars = [...bars, { name: comes, refusals: 0 }];
    if (isRefused) bars = bars.map((each) => (each.name === goes ? { ...each, refusals: each.refusals + 1 } : each));
    if (what === "ask") isAsked = !isAsked;
    done.push(`${what ?? ""} ${goes ?? ""} ${comes ?? ""}`);
    draw();
    const told = done.join(", ");
    expect(inView(), told).toEqual([isAsked ? "No" : (bars.at(-1)?.name ?? "Snooze")]);
    expect(cameInView.slice(came), told).toEqual(isCome ? [!isAsked] : []);
    expect(seen.mock.calls.length - scrolled, told).toBe(isRefused ? 1 : 0);
    for (const button of footer()?.querySelectorAll<HTMLButtonElement>('[type="submit"]') ?? [])
      expect(button.form?.dataset.name, told).toBe(button.textContent);
  }
  act(() => {
    root.unmount();
  });
  page.remove();
});
