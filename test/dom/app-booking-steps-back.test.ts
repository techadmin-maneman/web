// Stepping back in the booking sheet (apps/app/src/booking/sheet-actions.ts): from the day and time to the service, or
// from the review, back or to change the address. The time held is let go for someone else, and what went wrong on the
// step left, as a time taken by another client, is no longer said on the next. A time that a press may still book is left
// only once the API says that it is gone.

import { describe, expect, it } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { BookingEvent } from "../../apps/app/src/booking/flow.ts";
import { useStepsBack } from "../../apps/app/src/booking/sheet-actions.ts";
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
  it("clears the day and time's error on going back to the service, so a new pick starts clean", () => {
    const { done, actions } = recorded();
    actions.stepBack();
    expect(done).toEqual(["problem null", "step back"]);
  });

  it("lets the time held go, and clears its error, on leaving the review", () => {
    const { done, actions } = recorded();
    const hold = holdOf();
    actions.leaveReview(hold, { kind: "back" });
    actions.leaveReview(hold, { kind: "changeAddress" });
    expect(done).toEqual([
      `let go ${hold.id}`,
      "problem null",
      "step back",
      `let go ${hold.id}`,
      "problem null",
      "step changeAddress",
    ]);
  });

  it.each([
    [
      "goes once the time is known to be gone",
      null,
      [`let go ${holdOf().id}`, "problem null", "step back", "problem null"],
    ],
    ["stays, and says why, where it is not", "Not now.", ["problem Not now."]],
  ])("asks first where a press may still book the time: %s", async (_, stays, then) => {
    const { done, actions } = recorded(stays);
    actions.leaveReview(holdOf(), { kind: "back" });
    await Promise.resolve();
    expect(done).toEqual(["problem null", "asked", ...then]);
  });
});
