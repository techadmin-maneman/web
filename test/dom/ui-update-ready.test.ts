// That a new build is waiting (packages/ui/UpdateReady.tsx), said in the message at the foot of the window: nothing until
// one waits, then its line and its button until it is pressed, after a save's own message too.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Messages } from "../../packages/ui/Messages.tsx";
import { hush, say, saidNow } from "../../packages/ui/say.ts";
import { UpdateReady } from "../../packages/ui/UpdateReady.tsx";

const build = vi.hoisted(() => ({
  ready: false,
  heard: new Set<() => void>(),
  taken: vi.fn(),
  rests: vi.fn(),
}));
vi.mock("@maneman/web-kit/sw-update", () => ({
  updateReady: () => build.ready,
  onUpdateReady: (listener: () => void) => {
    build.heard.add(listener);
    return () => build.heard.delete(listener);
  },
  applyUpdate: build.taken,
  atRest: build.rests,
}));

const copy = { line: "A new version is ready.", action: "Load it" };

let page: HTMLElement;
let root: Root;

const message = () => document.querySelector("[data-messages]");

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(Fragment, null, createElement(UpdateReady, { copy, resting: true }), createElement(Messages)),
    );
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("is said once a build waits, comes back after a save's message, and loads the build", () => {
  expect(message()?.textContent).toBe("");
  act(() => {
    build.ready = true;
    for (const listener of build.heard) listener();
  });
  expect(message()?.textContent).toContain(copy.line);
  act(() => {
    say({ words: "Saved" });
  });
  expect(message()?.textContent).not.toContain(copy.line);
  act(() => {
    const saved = saidNow();
    if (saved !== null) hush(saved);
  });
  expect(message()?.textContent).toContain(copy.line);
  act(() => {
    message()?.querySelector("button")?.click();
  });
  expect(build.taken).toHaveBeenCalledTimes(1);
});

it("waits while the screen is all controls, and is said once that is left", () => {
  const drawn = (held: boolean) => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(UpdateReady, { copy, resting: false, held }),
          createElement(Messages),
        ),
      );
    });
  };
  act(() => {
    build.ready = true;
    for (const listener of build.heard) listener();
  });
  expect(saidNow()?.words).toBe(copy.line);
  drawn(true);
  expect(saidNow()).toBeNull();
  drawn(false);
  expect(saidNow()?.words).toBe(copy.line);
});

it("says where the app loses nothing by loading again, and that it does once it is gone", () => {
  expect(build.rests).toHaveBeenLastCalledWith(true);
  act(() => {
    root.render(null);
  });
  expect(build.rests).toHaveBeenLastCalledWith(false);
});
