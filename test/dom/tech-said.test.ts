// The technician app's messages (apps/tech/src/frame/Said.tsx), fetched behind the first screen: one said before they are
// here is drawn once they are, a fetch that fails takes no screen away while there is nothing to say, and each person
// signed in reads what is said to them, from their first screen on, and nothing said to the one before.

import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { answered } from "./render-hook.ts";

const PART = "../../apps/tech/src/frame/said-parts.ts";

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

it("puts back what a message offers to, in one press", async () => {
  const say = await opened();
  let undone = 0;
  act(() => {
    say({
      words: "Request cancelled",
      undo: () => {
        undone += 1;
        return Promise.resolve(null);
      },
    });
  });
  const undo = () => document.querySelector<HTMLButtonElement>("[data-messages] button");
  await vi.waitFor(async () => {
    await answered();
    expect(undo()?.textContent).toBe("Undo");
  });
  await act(async () => {
    undo()?.click();
    await answered();
  });
  expect(undone).toBe(1);
  await vi.waitFor(async () => {
    await answered();
    expect(document.body.textContent).not.toContain("Request cancelled");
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
    return { messagesWith: () => () => "drawn" };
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

it("draws the second message too, where the first was what fetched them", async () => {
  let asked = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  sessionStorage.setItem("mm-reloaded-for-code", String(Date.now()));
  vi.doMock(PART, async (actual) => {
    asked += 1;
    if (asked === 1) throw new Error("no signal");
    return actual();
  });
  const say = await opened();
  const { hush } = await import("../../packages/ui/say.ts");
  await vi.waitFor(() => {
    expect(asked).toBe(1);
  });
  await answered();
  const says = async (words: string) => {
    const said = say({ words });
    await vi.waitFor(async () => {
      await answered();
      expect(document.body.textContent).toContain(words);
    });
    act(() => {
      hush(said);
    });
    await answered();
  };
  await says("Kit confirmed");
  await says("Job reassigned");
});

/** Signs in, drawing a first screen that says `words` as it opens, and gives back the way out. */
async function signedIn(words: string | null) {
  const { Said } = await import("../../apps/tech/src/frame/Said.tsx");
  const { say } = await import("../../packages/ui/say.ts");
  function Day() {
    useEffect(() => {
      if (words !== null) say({ words });
    }, []);
    return "The day";
  }
  act(() => {
    root.render(createElement("main", null, createElement(Day), createElement(Said)));
  });
  return () => {
    act(() => {
      root.render(null);
    });
  };
}

it("draws what the first screen says at once to somebody who signs in after a sign-out", async () => {
  const signOut = await signedIn("Kit confirmed");
  await vi.waitFor(async () => {
    await answered();
    expect(document.body.textContent).toContain("Kit confirmed");
  });
  signOut();
  await signedIn("Job reassigned");
  await vi.waitFor(async () => {
    await answered();
    expect(document.body.textContent).toContain("Job reassigned");
  });
});

it("never draws, to the next person signed in, what was said before messages were here", async () => {
  const signOut = await signedIn("Kit confirmed");
  signOut();
  await signedIn(null);
  await vi.waitFor(async () => {
    await answered();
    expect(document.querySelector("[data-messages]") === null).toBe(false);
  });
  expect(document.body.textContent).not.toContain("Kit confirmed");
});
