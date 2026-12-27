// The technician app's messages (apps/tech/src/frame/Said.tsx), fetched behind the first screen: one said before they are
// here is drawn once they are, and a fetch that fails takes no screen away while there is nothing to say.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { answered } from "./render-hook.ts";

const PART = "../../packages/ui/Messages.tsx";

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.resetModules();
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
  sessionStorage.clear();
  vi.doUnmock(PART);
  vi.restoreAllMocks();
});

/** The screen with its messages beside it, and what the app says through. */
async function opened() {
  const { Said } = await import("../../apps/tech/src/frame/Said.tsx");
  const { say } = await import("../../packages/ui/say.ts");
  act(() => {
    root.render(createElement("main", null, "The day", createElement(Said)));
  });
  return say;
}

it("draws what was said before they were here", async () => {
  const say = await opened();
  act(() => {
    say({ words: "Kit confirmed" });
  });
  await vi.waitFor(async () => {
    await answered();
    expect(document.body.textContent).toContain("Kit confirmed");
  });
});

it("leaves the screen as it is where they cannot be fetched and nothing is said, and asks again once something is", async () => {
  let asked = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  // Loaded again for a part a moment ago, so it is not again (packages/web-kit/load-or-reload.ts).
  sessionStorage.setItem("mm-reloaded-for-code", String(Date.now()));
  vi.doMock(PART, () => {
    asked += 1;
    if (asked === 1) throw new Error("no signal");
    return { Messages: () => "drawn" };
  });
  const say = await opened();
  await vi.waitFor(() => {
    expect(asked).toBe(1);
  });
  await answered();
  expect(page.textContent).toBe("The day");
  act(() => {
    say({ words: "Kit confirmed" });
  });
  await vi.waitFor(async () => {
    await answered();
    expect(page.textContent).toBe("The daydrawn");
  });
  expect(asked).toBe(2);
});
