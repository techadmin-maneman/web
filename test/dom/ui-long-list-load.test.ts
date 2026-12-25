// @vitest-environment jsdom
// A long list's first press on a page (packages/ui/select-box.tsx): what the box does until the list's code is here, and
// that the list is drawn in the press itself once it is.

import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChoiceOptions, Field, Select, type Choice } from "../../packages/ui/Field.tsx";
import { preloadScreens } from "../../packages/ui/lazyScreen.ts";

const code = vi.hoisted(() => {
  const { promise, resolve } = Promise.withResolvers<null>();
  return {
    here: promise,
    arrive: () => {
      resolve(null);
    },
  };
});
vi.mock("../../packages/ui/long-list.tsx", async (original) => {
  await code.here;
  return original();
});

const CITIES = Array.from({ length: 11 }, (_, at): Choice => [`c${String(at)}`, `City ${String(at)}`]);
const sent: string[] = [];
const page = document.createElement("div");
document.body.append(page);
const root = createRoot(page);

function City() {
  const [city, setCity] = useState("c0");
  return createElement(Field, {
    label: "City",
    children: (control) =>
      createElement(
        Select,
        {
          ...control,
          value: city,
          onChange: (event) => {
            sent.push(event.target.value);
            setCity(event.target.value);
          },
        },
        createElement(ChoiceOptions, { choices: CITIES }),
      ),
  });
}

const select = () => {
  const found = page.querySelector("select");
  if (found === null) throw new Error("no list");
  return found;
};
const press = () => {
  act(() => {
    select().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
    select().dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  });
};
/** A key as the browser sends it, and whether the box's own answer to it was held back. */
const key = (name: string): boolean => {
  const down = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  act(() => {
    select().dispatchEvent(down);
  });
  return down.defaultPrevented;
};
const list = () => page.querySelector('[role="listbox"]');

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal("matchMedia", (condition: string) => ({
    matches: condition === "(pointer: fine)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  Element.prototype.scrollIntoView = () => undefined;
  act(() => {
    root.render(createElement(City));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  act(() => {
    root.render(null);
  });
});

it("chooses nothing by a key typed before the list is here, and lets Tab go on", () => {
  expect(key("p")).toBe(false);
  press();
  expect(list()).toBeNull();
  expect(["p", "ArrowDown", "End"].map(key)).toEqual([true, true, true]);
  expect(key("Tab")).toBe(false);
  expect(sent).toEqual([]);
});

it.each([
  ["Escape", () => key("Escape")],
  ["a second press", press],
  [
    "leaving the box",
    () => {
      act(() => {
        select().blur();
      });
    },
  ],
])("gives the list up at %s before it is here", (_, giveUp) => {
  press();
  expect(key("p")).toBe(true);
  giveUp();
  expect(key("p")).toBe(false);
});

it("opens by itself as its code comes, then in the press", async () => {
  press();
  await act(async () => {
    code.arrive();
    await import("../../packages/ui/long-list.tsx");
    await vi.dynamicImportSettled();
  });
  expect(list()).not.toBeNull();
  act(() => {
    root.render(null);
  });
  act(() => {
    root.render(createElement(City));
  });
  press();
  expect(list()).not.toBeNull();
});

it("is drawn in the first press where its code was fetched ahead", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  const fresh = await import("../../packages/ui/Field.tsx");
  const ahead = await import("../../packages/ui/lazyScreen.ts");
  expect(ahead.preloadScreens).not.toBe(preloadScreens);
  const fetched = ahead.preloadScreens();
  await vi.runAllTimersAsync();
  await fetched;
  vi.useRealTimers();
  act(() => {
    root.render(
      createElement(
        fresh.Select,
        { "aria-label": "City", defaultValue: "c0" },
        createElement(fresh.ChoiceOptions, { choices: CITIES }),
      ),
    );
  });
  press();
  expect(list()).not.toBeNull();
});
