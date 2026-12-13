// A list read for the days chosen on its bar (apps/ops/src/lib/days-asked.ts): asked with the ends chosen and no
// others, and loading from the moment other days are, so no answer is ever shown as another period's.

import { act } from "react";
import { describe, expect, it } from "vitest";
import { useDaysAsked, type Days } from "../../apps/ops/src/lib/days-asked.ts";
import { ANY_DAY, type Period } from "../../packages/ui/useTableView.ts";
import { answered, renderHook } from "./render-hook.ts";

type Answer = { ok: true; body: string } | { ok: false; status: number; requestId: string | null };

/** The API, each question answered when the test says. */
function api() {
  const asked: Days[] = [];
  const waiting: ((answer: Answer) => void)[] = [];
  return {
    asked,
    ask: (days: Days) => {
      asked.push(days);
      return new Promise<Answer>((resolve) => waiting.push(resolve));
    },
    answer: async (nth: number, answer: Answer) => {
      act(() => {
        waiting[nth]?.(answer);
      });
      await answered();
    },
  };
}

const DECEMBER: Period = { from: "2026-12-01", to: "2026-12-31" };

describe("a list read for the days chosen", () => {
  it("leaves out an end left open", () => {
    const { asked, ask } = api();
    const hook = renderHook((period: Period) => useDaysAsked(period, ask), ANY_DAY);
    hook.rerender({ from: "2026-12-01", to: "" });
    hook.rerender(DECEMBER);
    expect(asked).toEqual([{}, { from: "2026-12-01" }, DECEMBER]);
    hook.unmount();
  });

  it("loads from the moment other days are chosen, the last answer never shown as theirs", async () => {
    const { ask, answer } = api();
    const hook = renderHook((period: Period) => useDaysAsked(period, ask), ANY_DAY);
    await answer(0, { ok: true, body: "the latest" });
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "the latest" });

    hook.rerender(DECEMBER);
    expect(hook.current()[0]).toEqual({ state: "loading" });
    await answer(1, { ok: true, body: "December's" });
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "December's" });
    hook.unmount();
  });

  it("shows the days last chosen, though an earlier question is answered after", async () => {
    const { ask, answer } = api();
    const hook = renderHook((period: Period) => useDaysAsked(period, ask), { from: "2026-12-01", to: "" });
    hook.rerender(DECEMBER);
    await answer(1, { ok: true, body: "December's" });
    await answer(0, { ok: true, body: "since December began" });
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "December's" });
    hook.unmount();
  });

  it("fails as the API did, to be asked again", async () => {
    const { asked, ask, answer } = api();
    const hook = renderHook((period: Period) => useDaysAsked(period, ask), DECEMBER);
    await answer(0, { ok: false, status: 500, requestId: "request-1" });
    expect(hook.current()[0]).toEqual({ state: "failed", notFound: false, requestId: "request-1" });
    act(() => {
      hook.current()[1]();
    });
    await answer(1, { ok: true, body: "December's" });
    expect(asked).toEqual([DECEMBER, DECEMBER]);
    expect(hook.current()[0]).toEqual({ state: "loaded", value: "December's" });
    hook.unmount();
  });
});
