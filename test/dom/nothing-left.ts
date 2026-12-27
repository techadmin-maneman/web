// A page's timers and frames go with it: one still to come once a test file has ended runs, or is cleared, with no window,
// and fails every test beside it. The browser drops them as its page goes; here each file does, for all.

import { afterAll } from "vitest";

const { setTimeout: later, clearTimeout: forget, setInterval: every, clearInterval: stop } = globalThis;
const timers = new Set<ReturnType<typeof later>>();
const intervals = new Set<ReturnType<typeof every>>();
const frames = new Set<number>();

const timed = (run: (...given: unknown[]) => void, ms?: number, ...given: unknown[]) => {
  const timer = later(() => {
    timers.delete(timer);
    run(...given);
  }, ms);
  timers.add(timer);
  return timer;
};
const again = (run: (...given: unknown[]) => void, ms?: number, ...given: unknown[]) => {
  const timer = every(run, ms, ...given);
  intervals.add(timer);
  return timer;
};
Reflect.set(globalThis, "setTimeout", Object.assign(timed, later));
Reflect.set(globalThis, "setInterval", Object.assign(again, every));

if (typeof requestAnimationFrame === "function") {
  const next = requestAnimationFrame.bind(globalThis);
  Reflect.set(globalThis, "requestAnimationFrame", (run: FrameRequestCallback) => {
    const frame = next((at) => {
      frames.delete(frame);
      run(at);
    });
    frames.add(frame);
    return frame;
  });
}

/** Drops whatever the page has still to do. */
export function dropWhatIsLeft(): void {
  for (const timer of timers) forget(timer);
  for (const timer of intervals) stop(timer);
  for (const frame of frames) cancelAnimationFrame(frame);
  timers.clear();
  intervals.clear();
  frames.clear();
}

// Set up before the file's own, so it is the last to run.
afterAll(dropWhatIsLeft);
