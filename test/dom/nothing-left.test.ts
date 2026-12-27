// A test file ends with nothing of its page still to come (./nothing-left.ts), a dialog closed as its last act included,
// whose copy leaves the page 300 ms on (packages/ui/overlay-leave.ts).

import { expect, it, vi } from "vitest";
import { dropWhatIsLeft } from "./nothing-left.ts";

const { setImmediate: turn } = globalThis;
const FRAME_AND_MORE = 60;

it("runs no timer, interval or frame once the page has gone", async () => {
  const ran = vi.fn();
  setTimeout(ran, 0);
  setTimeout(ran, 20);
  setInterval(ran, 5);
  requestAnimationFrame(ran);
  dropWhatIsLeft();
  await new Promise((done) => setTimeout(done, FRAME_AND_MORE));
  await new Promise(turn);
  expect(ran).not.toHaveBeenCalled();
});

it("runs each in its time while the page is there", async () => {
  const ran = vi.fn();
  setTimeout(ran, 0, "given");
  await vi.waitFor(() => {
    expect(ran).toHaveBeenCalledWith("given");
  });
});

it("leaves a timer behind, which would be the last of this file's acts", () => {
  setTimeout(() => {
    throw new Error("ran after its page had gone");
  }, 300);
});
