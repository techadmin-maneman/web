// A form of lines sent with none (apps/ops/src/lib/AddLine.tsx): nothing goes, and the button that adds one is marked and
// takes the keyboard, until a line is there.

import { act, createElement, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AddLine } from "../../apps/ops/src/lib/AddLine.tsx";
import { useMissing } from "../../packages/ui/useMissing.ts";

let page: HTMLDivElement;
let root: Root;
const send = vi.fn();

function Order() {
  const [lines, setLines] = useState(0);
  const add = useRef<HTMLButtonElement>(null);
  const missing = useMissing({ lines: lines === 0 ? "Add an item" : null });
  return createElement(
    "div",
    null,
    createElement(AddLine, {
      ref: add,
      missing: missing.at("lines"),
      onAdd: () => {
        setLines(lines + 1);
      },
      children: "Add an item",
    }),
    createElement("button", { type: "button", id: "send", onClick: missing.press(send) }, "Send"),
  );
}

const press = (found: HTMLElement | null) => {
  act(() => {
    found?.click();
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  send.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(Order));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("goes to the button that adds a line, says so, and sends once there is one", () => {
  const add = page.querySelector("button");
  expect(page.querySelector('[role="alert"]')).toBeNull();
  press(page.querySelector("#send"));
  expect(send).not.toHaveBeenCalled();
  expect(document.activeElement === add).toBe(true);
  expect(page.querySelector('[role="alert"]')?.textContent).toContain("Add an item");
  expect(add?.getAttribute("aria-describedby")).toBe(page.querySelector('[role="alert"]')?.id);
  press(add);
  expect(page.querySelector('[role="alert"]')).toBeNull();
  press(page.querySelector("#send"));
  expect(send).toHaveBeenCalledOnce();
});
