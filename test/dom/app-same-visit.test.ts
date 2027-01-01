// What a press in the booking sheet says (apps/app/src/booking/sheet-actions.ts, useProblem) once its step has gone: said
// nowhere, though the same step has come again since.

import { act } from "react";
import { expect, it } from "vitest";
import type { Step } from "../../apps/app/src/booking/flow.ts";
import { useProblem } from "../../apps/app/src/booking/sheet-actions.ts";
import { renderHook } from "./render-hook.ts";

const WHEN: Step = { kind: "when" };
const ADDRESS: Step = { kind: "address", refused: false };

it.each(["setProblem", "say"] as const)("says what a press came to on its own visit to a step alone: %s", (how) => {
  const sheet = renderHook((step: Step) => useProblem(step), WHEN);
  const before = sheet.current()[how];
  act(() => {
    before("Gone");
  });
  expect(sheet.current().problem).toBe("Gone");
  sheet.rerender(ADDRESS);
  expect(sheet.current().problem).toBeNull();
  sheet.rerender(WHEN);
  act(() => {
    before("Gone");
  });
  expect(sheet.current().problem).toBeNull();
  sheet.unmount();
});
