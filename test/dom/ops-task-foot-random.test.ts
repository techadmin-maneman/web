// A task's bar (apps/ops/src/tasks/TaskBar.tsx) pressed by chance, the same for each seed: one press is out at a time, and
// why one was refused is said until another is begun, and no longer. A box beside the bar is changed by chance too, and
// each press, Try again's with the rest, sends what the box holds then.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TaskBar, TaskBarPlace, type Act } from "../../apps/ops/src/tasks/TaskBar.tsx";
import { SAID } from "../../packages/ui/words.ts";
import { drawMessages } from "./draw-messages.ts";

/** A message taken off the page is seen going for less than this. */
const GONE_MS = 200;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
drawMessages();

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

it.each(Array.from({ length: 40 }, (_, seed) => seed))("sends one press at a time, seed %i", async (seed) => {
  const next = numbers(seed);
  const out: ((said: string | null) => void)[] = [];
  let sent = 0;
  let box = 0;
  let sentWith = 0;
  const workWith = (chosen: number) => () => {
    sent += 1;
    sentWith = chosen;
    return new Promise<string | null>((answer) => out.push(answer));
  };
  const sends = (id: string): Act => ({ id, label: id, icon: "M0 0", work: workWith(box) });
  const opens: Act = { id: "give", label: "give", icon: "M0 0", opens: () => undefined };
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  const draw = () => {
    const bar = createElement(TaskBar, { acts: [sends("copy"), sends("main")] });
    act(() => {
      root.render(createElement(TaskBarPlace, { subject: "Manoj Iyer", left: [sends("own"), opens], children: bar }));
    });
  };
  draw();
  let refused: string | null = null;
  for (let step = 0; step < 30; step += 1) {
    const isOut = out.length > 0;
    if (next() < 0.3) {
      box += 1;
      draw();
    }
    if (isOut && next() < 0.5) {
      refused = next() < 0.5 ? `Refused at ${String(step)}` : null;
      await act(async () => {
        out.pop()?.(refused);
        await vi.advanceTimersByTimeAsync(GONE_MS);
      });
    } else {
      const buttons = [...document.querySelectorAll("button")].filter(
        (each) => page.contains(each) || each.textContent === SAID.again,
      );
      const button = buttons[Math.floor(next() * buttons.length)];
      const before = sent;
      await act(async () => {
        button?.click();
        await vi.advanceTimersByTimeAsync(GONE_MS);
      });
      expect(sent - before).toBeLessThanOrEqual(isOut ? 0 : 1);
      if (sent > before) expect(sentWith, `step ${String(step)}`).toBe(box);
      if (!isOut) refused = null;
    }
    expect(out.length).toBeLessThanOrEqual(1);
    const said = document.body.textContent.match(/Refused at \d+/g) ?? [];
    expect([...new Set(said)], `step ${String(step)}`).toEqual(refused === null ? [] : [refused]);
  }
  act(() => {
    root.unmount();
  });
  page.remove();
});
