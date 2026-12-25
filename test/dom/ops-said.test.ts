// What a console screen says it did (apps/ops/src/lib/said.ts), in the message at the foot of the window: the same words
// said again show again.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSaid } from "../../apps/ops/src/lib/said.ts";
import { Messages } from "../../packages/ui/Messages.tsx";
import { Toast } from "../../packages/ui/Toast.tsx";

function Screen() {
  const [said, say] = useSaid();
  const save = createElement("button", {
    onClick: () => {
      say("Saved.");
    },
  });
  return createElement(
    "div",
    null,
    save,
    said !== null && createElement(Toast, { key: said.nth, children: said.words }),
    createElement(Messages),
  );
}

const page = document.createElement("div");
const drawn = createRoot(page);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.append(page);
  act(() => {
    drawn.render(createElement(Screen));
  });
});

afterEach(() => {
  act(() => {
    drawn.unmount();
  });
  vi.useRealTimers();
});

it("shows the same words each time they are said", () => {
  const save = () => {
    act(() => {
      page.querySelector("button")?.click();
    });
  };
  const toast = () => document.querySelector("[role=status]")?.textContent;
  save();
  expect(toast()).toBe("Saved.");
  act(() => {
    vi.advanceTimersByTime(10_000);
  });
  expect(toast()).toBeUndefined();
  save();
  expect(toast()).toBe("Saved.");
});
