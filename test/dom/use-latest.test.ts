// What a page read, or what a write has since made of it (apps/ops/src/lib/useLatest.ts): a write begun before the page
// was read again changes what it reads now, not what it read then.

import { act } from "react";
import { describe, expect, it } from "vitest";
import type { Loaded } from "@maneman/ui/useLoad";
import { useLatest } from "../../apps/ops/src/lib/useLatest.ts";
import { renderHook } from "./render-hook.ts";

type Days = readonly string[];
const read = (...days: string[]): Loaded<Days> => ({ state: "loaded", value: days });
const without = (gone: string) => (days: Days) => days.filter((day) => day !== gone);

/** The hook over one read, as a screen holds it. */
const shown = (first: Loaded<Days>) => {
  const hook = renderHook((loaded: Loaded<Days>) => useLatest(loaded), first);
  return { ...hook, days: () => hook.current()[0] };
};

describe("what a page shows after a write", () => {
  it("takes a change on to what was read since the write began", () => {
    const { current, days, rerender, unmount } = shown(read("Diwali", "Holi"));
    const [, change] = current();
    rerender(read("Diwali", "Holi", "Christmas"));
    act(() => {
      change(without("Holi"));
    });
    expect(days()).toEqual(["Diwali", "Christmas"]);
    unmount();
  });

  it("makes each change to what the one before it left", () => {
    const { current, days, unmount } = shown(read("Diwali", "Holi"));
    const [, change] = current();
    act(() => {
      change((all) => [...all, "Christmas"]);
      change(without("Diwali"));
    });
    expect(days()).toEqual(["Holi", "Christmas"]);
    unmount();
  });

  it("shows what is read next in place of the change", () => {
    const { current, days, rerender, unmount } = shown(read("Diwali"));
    act(() => {
      current()[1](["Holi"]);
    });
    expect(days()).toEqual(["Holi"]);
    rerender(read("Diwali", "Holi"));
    expect(days()).toEqual(["Diwali", "Holi"]);
    unmount();
  });

  it("changes nothing while there is nothing to change", () => {
    const { current, days, unmount } = shown({ state: "loading" });
    act(() => {
      current()[1](without("Holi"));
    });
    expect(days()).toBeNull();
    unmount();
  });
});
