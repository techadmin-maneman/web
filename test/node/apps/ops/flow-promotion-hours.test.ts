// The hours a promotional message goes in, and until when whoever is at it waits, as its card and its drawer say them
// (apps/ops/src/flows/flow-view.ts).

import { expect, it } from "vitest";
import { hoursOf, type FlowView } from "../../../../apps/ops/src/flows/flow-view.ts";

const step = {
  ...({ id: "offer", kind: "message", template: "own_patch_nudge_v1" } as const),
  ...({ goes: "any_time", late: "any", next: "end" } as const),
};
const flow = (changed: { promotional?: boolean; now?: boolean; waiting?: Record<string, number> } = {}) => {
  const { promotional = true, now = false, waiting = { offer: 3 } } = changed;
  return {
    messages: [{ template: step.template, promotional }],
    promotion_hours: { opens: 570, closes: 1260, now },
    waiting,
  } as unknown as FlowView;
};

it("says the hours, and until when those at it wait outside them", () => {
  expect(hoursOf(flow(), step)).toEqual({ from: "9:30 am", to: "9 pm", until: "9:30 am" });
});

it.each([
  ["within the hours", flow({ now: true }), step],
  ["with nobody at it", flow({ waiting: {} }), step],
  ["where it waits for the reminder hour", flow(), { ...step, goes: "from_reminder_hour" } as const],
])("says nobody waits for them %s", (_, given, message) => {
  expect(hoursOf(given, message)).toEqual({ from: "9:30 am", to: "9 pm", until: null });
});

it("says none for a message that keeps none", () => {
  expect(hoursOf(flow({ promotional: false }), step)).toBeNull();
});
