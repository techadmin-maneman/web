// The part of the technician app a signed-in phone draws (apps/tech/src/lib/useSignedIn.ts): fetched behind the sign-in, not
// before it has drawn; drawn with no wait once it is here; and said by the error boundary where it will not load.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { broken } from "../../apps/tech/src/content.ts";
import { answered, renderHook } from "./render-hook.ts";

const PART = "../../apps/tech/src/SignedIn.tsx";
const SignedIn = () => null;

let fetched: number;

/** The part as the network gives it, and the module that asks for it, as a page just opened has it. */
async function opened(part: () => { SignedIn: typeof SignedIn }) {
  vi.doMock(PART, () => {
    fetched += 1;
    return part();
  });
  return import("../../apps/tech/src/lib/useSignedIn.ts");
}

beforeEach(() => {
  fetched = 0;
  vi.resetModules();
});

afterEach(() => {
  vi.doUnmock(PART);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("is fetched behind the sign-in, once that has drawn, and then drawn with no wait", async () => {
  const { useFetchedAhead, useSignedIn } = await opened(() => ({ SignedIn }));
  vi.useFakeTimers();
  const signIn = renderHook(() => {
    useFetchedAhead(true);
  });
  await vi.advanceTimersByTimeAsync(900);
  expect(fetched).toBe(0);
  await vi.advanceTimersByTimeAsync(200);
  vi.useRealTimers();
  await vi.waitFor(() => {
    expect(fetched).toBe(1);
  });
  await answered();
  signIn.unmount();

  const inside = renderHook(useSignedIn);
  expect(inside.current()).toBe(SignedIn);
  expect(fetched).toBe(1);
  inside.unmount();
});

it("is not fetched behind the sign-in on a phone that is signed in, but as its screens are asked for", async () => {
  const { useFetchedAhead, useSignedIn } = await opened(() => ({ SignedIn }));
  vi.useFakeTimers();
  const app = renderHook(() => {
    useFetchedAhead(false);
  });
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetched).toBe(0);
  vi.useRealTimers();
  app.unmount();

  const inside = renderHook(useSignedIn);
  expect(inside.current()).toBeNull();
  await vi.waitFor(async () => {
    await answered();
    expect(inside.current()).toBe(SignedIn);
  });
  inside.unmount();
});

it.each([
  ["", false],
  [", and while an SOS holds the page", true],
])("is said not to have loaded, with the way to try again, where it will not%s", async (_, held) => {
  // Loaded again for it a moment ago, so it is not again (packages/web-kit/load-or-reload.ts).
  sessionStorage.setItem("mm-reloaded-for-code", String(Date.now()));
  const { begin } = await import("../../packages/web-kit/mid-act.ts");
  const letGo = held ? begin("sos") : () => undefined;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { useSignedIn } = await opened(() => {
    throw new Error("the part is gone");
  });
  const { ErrorBoundary } = await import("../../apps/tech/src/frame/ErrorBoundary.tsx");
  const Screens = () => (useSignedIn() === null ? "waiting" : "here");
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const page = document.createElement("div");
  document.body.append(page);
  const root: Root = createRoot(page);
  act(() => {
    root.render(createElement(ErrorBoundary, null, createElement(Screens)));
  });
  expect(page.textContent).toBe("waiting");
  await vi.waitFor(async () => {
    await answered();
    expect(page.textContent).toContain(broken.message);
  });
  act(() => {
    root.unmount();
  });
  letGo();
  page.remove();
  sessionStorage.clear();
});
