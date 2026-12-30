// What greys a button for want of a network (apps/tech/src/session.ts): the phone's own word, never a call that went
// unanswered; and a phone that found a network without saying so is asked, so no button stays grey.

import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "./render-hook.ts";

const heard = vi.hoisted(() => ({ tell: (_reached: boolean): void => undefined }));
vi.mock("../../apps/tech/src/api.ts", async (original) => ({
  ...(await original<typeof import("../../apps/tech/src/api.ts")>()),
  onReach: (listener: (reached: boolean) => void) => {
    heard.tell = listener;
    return () => undefined;
  },
}));

const { useNoNetwork } = await import("../../apps/tech/src/session.ts");

let network = true;
let gone = (): void => undefined;
const drawn = () => {
  const hook = renderHook(useNoNetwork);
  gone = hook.unmount;
  return hook;
};
const says = (type: string, on: EventTarget = window) => {
  act(() => {
    on.dispatchEvent(new Event(type));
  });
};
const answered = (reached: boolean) => {
  act(() => {
    heard.tell(reached);
  });
};

beforeEach(() => {
  network = true;
  vi.useFakeTimers();
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => network);
});
afterEach(() => {
  gone();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("stays live when a call goes unanswered and the phone still has its network", () => {
  const { current } = drawn();
  answered(false);
  expect(current()).toBe(false);
});

it("greys as the phone loses its network, and wakes as it says it is back", () => {
  const { current } = drawn();
  network = false;
  says("offline");
  expect(current()).toBe(true);
  network = true;
  says("online");
  expect(current()).toBe(false);
});

it("wakes within three seconds where the phone found a network and said nothing", () => {
  network = false;
  const { current } = drawn();
  expect(current()).toBe(true);
  network = true;
  act(() => {
    vi.advanceTimersByTime(3_000);
  });
  expect(current()).toBe(false);
});

it.each([
  ["the app comes to the front", "visibilitychange", () => document],
  ["the page is shown again", "pageshow", () => window],
])("wakes as %s", (_what, type, on) => {
  network = false;
  const { current } = drawn();
  network = true;
  says(type, on());
  expect(current()).toBe(false);
});

it("wakes at an answer, whatever the phone says, until the phone loses its network again", () => {
  network = false;
  const { current } = drawn();
  answered(true);
  act(() => {
    vi.advanceTimersByTime(9_000);
  });
  expect(current()).toBe(false);
  says("offline");
  expect(current()).toBe(true);
});
