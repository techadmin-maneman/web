// A step's mark (packages/ui/StepMark.tsx) taken through its states by chance, the same for each seed: its tick draws in
// only where the step was seen before it was done, and one opened done stands whole until it is sent back.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { StepMark } from "../../packages/ui/StepMark.tsx";
import styles from "../../packages/ui/step-mark.module.css";

const STATES = ["done", "now", "todo", "fix"] as const;

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))("draws a tick in once seen undone: seed %i", (seed) => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  let at = seed;
  const pick = () => {
    at = (at * 48_271) % 2_147_483_647;
    return STATES[at % STATES.length] ?? "done";
  };
  const host = document.createElement("div");
  const root = createRoot(host);
  const did: string[] = [];
  for (let step = 0; step < 12; step += 1) {
    const state = pick();
    did.push(state);
    act(() => {
      root.render(createElement(StepMark, { state, n: 3 }));
    });
    const tick = host.querySelector("svg")?.parentElement?.classList.contains(styles.drawnIn ?? "");
    const seenUndone = did.some((each) => each !== "done");
    expect(tick, did.join(", ")).toBe(state === "done" ? seenUndone : undefined);
  }
  act(() => {
    root.unmount();
  });
});
