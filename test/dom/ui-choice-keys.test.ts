// The keys of a few choices of which one is chosen (packages/ui/useRadioKeys.ts), in a row of pills and in a track: the
// arrows choose, Home and End reach the ends, and Tab stops once.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Segmented } from "../../packages/ui/Segmented.tsx";
import { ToggleButton } from "../../packages/ui/ToggleButton.tsx";
import { ToggleGroup } from "../../packages/ui/ToggleGroup.tsx";

type View = "day" | "week" | "month";
const VIEWS = [
  ["day", "Day"],
  ["week", "Week"],
  ["month", "Month"],
] as const satisfies readonly (readonly [View, string])[];

interface Start {
  readonly start: View | null;
  /** One that cannot be used now. */
  readonly off?: View;
}

function Pills({ start, off }: Start) {
  const [view, setView] = useState(start);
  const pills = VIEWS.map(([each, words]) =>
    createElement(
      ToggleButton,
      {
        key: each,
        pressed: view === each,
        disabled: each === off,
        onClick: () => {
          setView(each);
        },
      },
      words,
    ),
  );
  return createElement(ToggleGroup, { label: "Show", children: pills });
}

function Track({ start }: Start) {
  const [view, setView] = useState(start);
  return createElement(Segmented<View>, { label: "Show", options: VIEWS, value: view, onChange: setView });
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

const radios = () => [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]:enabled')];
const chosen = () =>
  radios()
    .filter((each) => each.getAttribute("aria-checked") === "true")
    .map((each) => each.textContent);
const stops = () =>
  radios()
    .filter((each) => each.tabIndex === 0)
    .map((each) => each.textContent);

/** A key pressed on the one Tab stops at, and what is then chosen, stopped at and holds the keyboard. */
function press(key: string, held: KeyboardEventInit = {}) {
  act(() => {
    radios()
      .find((each) => each.tabIndex === 0)
      ?.focus();
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...held }),
    );
  });
  expect(stops()).toEqual([document.activeElement?.textContent]);
  return chosen();
}

describe.each([
  ["a group of pills", Pills],
  ["a track of segments", Track],
])("%s", (_, Part) => {
  const draw = (props: Start) => {
    act(() => {
      root.render(createElement(Part, props));
    });
  };

  it("moves and chooses by the arrows, round from one end to the other", () => {
    draw({ start: "day" });
    expect(press("ArrowRight")).toEqual(["Week"]);
    expect(press("ArrowDown")).toEqual(["Month"]);
    expect(press("ArrowRight")).toEqual(["Day"]);
    expect(press("ArrowLeft")).toEqual(["Month"]);
    expect(press("ArrowUp")).toEqual(["Week"]);
  });

  it("reaches its ends by Home and End", () => {
    draw({ start: "week" });
    expect(press("End")).toEqual(["Month"]);
    expect(press("Home")).toEqual(["Day"]);
  });

  it("is one Tab stop, on the first while none is chosen", () => {
    draw({ start: null });
    expect(stops()).toEqual(["Day"]);
    expect(chosen()).toEqual([]);
  });

  it("leaves other keys, and the browser's own, alone", () => {
    draw({ start: "day" });
    expect(press("a")).toEqual(["Day"]);
    expect(press("ArrowRight", { altKey: true })).toEqual(["Day"]);
  });
});

it("passes over a pill that cannot be used", () => {
  act(() => {
    root.render(createElement(Pills, { start: "day", off: "week" }));
  });
  expect(press("ArrowRight")).toEqual(["Month"]);
});

it("keeps each a stop of its own where a track's choices are toggles", () => {
  act(() => {
    root.render(
      createElement(Segmented<View>, {
        label: "Show",
        options: VIEWS,
        value: "day",
        pressed: true,
        onChange: () => undefined,
      }),
    );
  });
  expect([...container.querySelectorAll("button")].map((each) => each.tabIndex)).toEqual([0, 0, 0]);
});
