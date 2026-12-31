// Stepping back in the booking sheet (apps/app/src/booking/sheet-actions.ts): from the day and time to the service, or
// from the review, back or to change the address. The time held is let go for someone else. A time that a press may still
// book is left only once the API says that it is gone. And what a press came to, as a time taken by another client, is
// said on the step it was pressed on alone.

import { act } from "react";
import { describe, expect, it } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { BookingEvent, Step } from "../../apps/app/src/booking/flow.ts";
import { useProblem, useStepsBack } from "../../apps/app/src/booking/sheet-actions.ts";
import { booking } from "../../apps/app/src/content.ts";
import { holdOf } from "./app-holds.ts";
import { renderHook } from "./render-hook.ts";

/**
 * The sheet's actions, each one written down in the order it happened. `stays`: what is said where the time held may
 * still be booked and cannot be left, or null where it can; left out, no press went unanswered.
 */
function recorded(stays?: string | null) {
  const done: string[] = [];
  const drawn = renderHook(() =>
    useStepsBack({
      pays: {
        letGo: (hold) => done.push(`let go ${hold.id}`),
        mayLand: () => stays !== undefined,
        leave: (_: Hold, go) => {
          done.push("asked");
          if (stays === null) go();
          return Promise.resolve(stays ?? null);
        },
      },
      once: (work) => work(),
      setProblem: (problem) => done.push(`problem ${String(problem)}`),
      dispatch: (event: BookingEvent) => done.push(`step ${event.kind}`),
    }),
  );
  const actions = drawn.current();
  return { done, actions };
}

describe("stepping back", () => {
  it("goes back to the service from the day and time", () => {
    const { done, actions } = recorded();
    actions.stepBack();
    expect(done).toEqual(["step back"]);
  });

  it("lets the time held go on leaving the review", () => {
    const { done, actions } = recorded();
    const hold = holdOf();
    actions.leaveReview(hold, { kind: "back" });
    actions.leaveReview(hold, { kind: "changeAddress" });
    expect(done).toEqual([`let go ${hold.id}`, "step back", `let go ${hold.id}`, "step changeAddress"]);
  });

  it.each([
    ["goes once the time is known to be gone", null, [`let go ${holdOf().id}`, "step back", "problem null"]],
    ["stays, and says why, where it is not", "Not now.", ["problem Not now."]],
  ])("asks first where a press may still book the time: %s", async (_, stays, then) => {
    const { done, actions } = recorded(stays);
    actions.leaveReview(holdOf(), { kind: "back" });
    await Promise.resolve();
    expect(done).toEqual(["problem null", "asked", ...then]);
  });
});

describe("what a press came to", () => {
  const pay = (id: string, kind: "pay" | "failed" = "pay"): Step => ({ kind, hold: holdOf({ id }) });
  const [FIRST, SECOND] = ["a1b2c3d4-0000-4000-8000-000000000001", "a1b2c3d4-0000-4000-8000-000000000002"];
  const steps: Readonly<Record<string, Step>> = {
    "the service": { kind: "service" },
    "the address": { kind: "address", refused: false },
    "the day and time": { kind: "when" },
    "a time held": pay(FIRST),
    "another held": pay(SECOND),
    "the time released": { kind: "expired" },
  };
  const names = Object.keys(steps);
  const drawn = (step: Step | undefined) => renderHook(useProblem, step ?? { kind: "loading" });

  it.each(names.flatMap((from) => names.filter((to) => to !== from).map((to) => [from, to] as const)))(
    "on %s, is not said on %s, nor on the first again: said before it is left, or after",
    (from, to) => {
      for (const isLate of [false, true]) {
        const line = drawn(steps[from]);
        const { setProblem, say } = line.current();
        const says = () => {
          for (const each of [setProblem, say]) {
            act(() => {
              each("Not now.");
            });
          }
        };
        if (!isLate) says();
        expect(line.current().problem).toBe(isLate ? null : "Not now.");
        line.rerender(steps[to]);
        if (isLate) says();
        expect(line.current().problem).toBeNull();
        line.rerender(steps[from]);
        if (isLate) says();
        expect(line.current().problem).toBeNull();
        line.unmount();
      }
    },
  );

  it("is still said as the same hold is priced again, or its payment failed", () => {
    const line = drawn(pay(FIRST));
    const { setProblem } = line.current();
    line.rerender(pay(FIRST, "failed"));
    act(() => {
      setProblem("Not now.");
    });
    expect(line.current().problem).toBe("Not now.");
    line.rerender(pay(FIRST));
    expect(line.current().problem).toBe("Not now.");
    line.unmount();
  });

  it("gives way, of a code, to a time that is over, until what became of it", () => {
    const line = drawn(pay(FIRST));
    const says = (words: string) => {
      act(() => {
        line.current().say(words);
      });
      return line.current().problem;
    };
    const isNow = (words: string | null) => {
      act(() => {
        line.current().setProblem(words);
      });
    };
    isNow(booking.checkingAgain);
    expect(says("Not now.")).toBe(booking.checkingAgain);
    isNow(null);
    expect(says("Not now.")).toBe("Not now.");
    line.unmount();
  });
});
