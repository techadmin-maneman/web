// The patch a technician picks at the close (apps/tech/src/steps/CurrentPatch.tsx). Safari on a Mac and Firefox have no
// picker for a month, so it is typed: the box keeps each letter, and only a whole month goes with the close, which the
// API would refuse for part of one.

import { act } from "react";
import { describe, expect, it } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { usePatchPicked } from "../../apps/tech/src/steps/CurrentPatch.tsx";
import { renderHook } from "./render-hook.ts";

const card = (current_patch: Job["current_patch"]) => ({ current_patch }) as Job;

const UNSAID = { wears: null, brand: "", kind: null, month: "", lastService: "" };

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
        hook.current()[1]({ ...UNSAID, wears: true, kind: "silk", month: typed });
      });
      expect(hook.current()[0].month).toBe(typed);
      expect(hook.current()[2]).toEqual({ kind: "silk", brand: null, fitted_month: sent, last_service_date: null });
    }
    hook.unmount();
  });

  it("waits for the type of one they wear, and says nothing of one once they wear none", () => {
    const hook = renderHook(() => usePatchPicked(card(null), null));
    const typed = { ...UNSAID, brand: " Norvane ", month: "2026-07", lastService: "2026-08-20" };
    act(() => {
      hook.current()[1]({ ...typed, wears: true });
    });
    expect(hook.current()[2]).toBeNull();
    act(() => {
      hook.current()[1]({ ...typed, wears: true, kind: "mono" });
    });
    const dates = { fitted_month: "2026-07", last_service_date: "2026-08-20" };
    expect(hook.current()[2]).toEqual({ kind: "mono", brand: "Norvane", ...dates });
    act(() => {
      hook.current()[1]({ ...typed, wears: false, kind: "mono" });
    });
    expect(hook.current()[2]).toEqual({ kind: "none", brand: null, fitted_month: null, last_service_date: null });
    hook.unmount();
  });

  it("is the card's as it was recorded, where nothing is picked", () => {
    const dates = { fitted_month: "2026-04", last_service_date: "2026-08-20" };
    const worn = { kind: "mono", brand: "Norvane", ...dates } as const;
    const hook = renderHook(() => usePatchPicked(card(worn), null));
    expect(hook.current()[2]).toEqual(worn);
    hook.unmount();
  });
});
