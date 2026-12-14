// The patch a technician picks at the close (apps/tech/src/steps/CurrentPatch.tsx). Safari on a Mac and Firefox have no
// picker for a month, so it is typed: the box keeps each letter, and only a whole month goes with the close, which the
// API would refuse for part of one.

import { act } from "react";
import { describe, expect, it } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { usePatchPicked } from "../../apps/tech/src/steps/CurrentPatch.tsx";
import { renderHook } from "./render-hook.ts";

const card = (current_patch: Job["current_patch"]) => ({ current_patch }) as Job;

describe("the patch picked", () => {
  it("is sent with its month once that is whole, and as not known until then", () => {
    const hook = renderHook(() => usePatchPicked(card(null), null));
    expect(hook.current()[2]).toBeNull();
    for (const [typed, sent] of [
      ["2026", null],
      ["2026-0", null],
      ["2026-09", "2026-09"],
    ] as const) {
      act(() => {
        hook.current()[1]({ kind: "silk", fitted_month: typed });
      });
      expect(hook.current()[0]).toEqual({ kind: "silk", fitted_month: typed });
      expect(hook.current()[2]).toEqual({ kind: "silk", fitted_month: sent });
    }
    hook.unmount();
  });

  it("is the card's as it was recorded, where nothing is picked", () => {
    const worn = { kind: "mono", fitted_month: "2026-04" } as const;
    const hook = renderHook(() => usePatchPicked(card(worn), null));
    expect(hook.current()[2]).toEqual(worn);
    hook.unmount();
  });
});
