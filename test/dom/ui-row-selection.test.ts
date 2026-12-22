// The rows chosen in a list (packages/ui/useRowSelection.ts): one by its box, a run with Shift, every row shown by the
// head's box, a row no longer shown let go, and a choice made as the rows are drawn again kept.

import { act, useEffect, useLayoutEffect, useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { useRowSelection, type RowSelection } from "../../packages/ui/useRowSelection.ts";
import { renderHook } from "./render-hook.ts";

const ROWS = ["a", "b", "c", "d"];
const chosen = (hook: { current: () => { selected: ReadonlySet<string> } }) => [...hook.current().selected].sort();

/** The rows drawn again, and something pressed before the selection has looked at which of them are still shown. */
function usePressedAsDrawn({ rows, press }: { rows: readonly string[]; press?: (selection: RowSelection) => void }) {
  const drawn = useRef<RowSelection | null>(null);
  useEffect(() => {
    if (drawn.current !== null) press?.(drawn.current);
  }, [press]);
  const selection = useRowSelection(rows);
  useLayoutEffect(() => {
    drawn.current = selection;
  });
  return selection;
}

/** A list that holds the choice itself, and how many it holds, shown or not. */
function useKept(rows: readonly string[]) {
  const kept = useState<ReadonlySet<string>>(new Set());
  return { ...useRowSelection(rows, [], kept), held: [...kept[0]].sort() };
}

describe("the rows chosen in a list", () => {
  it("keeps what a search hides where the list holds the choice, the head's box taking the rows shown alone", () => {
    const hook = renderHook(useKept, ROWS);
    act(() => {
      hook.current().toggle("a", false);
    });
    act(() => {
      hook.rerender(["c", "d"]);
    });
    expect(chosen(hook)).toEqual([]);
    act(() => {
      hook.current().toggleAll();
    });
    expect(hook.current().all).toBe(true);
    expect(hook.current().held).toEqual(["a", "c", "d"]);
    act(() => {
      hook.current().toggleAll();
    });
    act(() => {
      hook.rerender(ROWS);
    });
    expect(chosen(hook)).toEqual(["a"]);
    hook.unmount();
  });

  it("ticks one, then a run to it with Shift, and clears a run the same way", () => {
    const hook = renderHook(useRowSelection, ROWS);
    act(() => {
      hook.current().toggle("a", false);
    });
    act(() => {
      hook.current().toggle("c", true);
    });
    expect(chosen(hook)).toEqual(["a", "b", "c"]);
    act(() => {
      hook.current().toggle("b", true);
    });
    // From c, the last ticked, back to b: b is chosen, so the run is cleared.
    expect(chosen(hook)).toEqual(["a"]);
    hook.unmount();
  });

  it("lets go of a row narrowed away, so it is not chosen when it is shown again", () => {
    const hook = renderHook(useRowSelection, ROWS);
    act(() => {
      hook.current().toggleAll();
    });
    act(() => {
      hook.rerender(["a"]);
    });
    act(() => {
      hook.rerender(ROWS);
    });
    expect(chosen(hook)).toEqual(["a"]);
    hook.unmount();
  });

  it("keeps only the rows named, as after acting on a choice", () => {
    const hook = renderHook(useRowSelection, ROWS);
    act(() => {
      hook.current().toggleAll();
    });
    act(() => {
      hook.current().only(["c"]);
    });
    expect(chosen(hook)).toEqual(["c"]);
    hook.unmount();
  });

  it("lets go of the rows an action is done with, the rest kept", () => {
    const hook = renderHook(useRowSelection, ROWS);
    act(() => {
      hook.current().toggleAll();
    });
    act(() => {
      hook.current().drop(["a", "d"]);
    });
    expect(chosen(hook)).toEqual(["b", "c"]);
    hook.unmount();
  });

  it("takes every row shown by the head's box, then none, and keeps only rows still shown", () => {
    const hook = renderHook(useRowSelection, ROWS);
    act(() => {
      hook.current().toggleAll();
    });
    expect(hook.current().all).toBe(true);
    hook.rerender(["a", "b"]);
    expect(chosen(hook)).toEqual(["a", "b"]);
    act(() => {
      hook.current().toggleAll();
    });
    expect(chosen(hook)).toEqual([]);
    hook.unmount();
  });

  it("stays cleared where the rows were drawn again as it was cleared", () => {
    const hook = renderHook(usePressedAsDrawn, { rows: ROWS });
    act(() => {
      hook.current().toggleAll();
    });
    hook.rerender({
      rows: [...ROWS],
      press: (selection: RowSelection) => {
        selection.clear();
      },
    });
    expect(chosen(hook)).toEqual([]);
    hook.unmount();
  });

  it("keeps a row ticked as the rows were drawn again", () => {
    const hook = renderHook(usePressedAsDrawn, { rows: ROWS });
    hook.rerender({
      rows: [...ROWS],
      press: (selection: RowSelection) => {
        selection.toggle("b", false);
      },
    });
    expect(chosen(hook)).toEqual(["b"]);
    hook.unmount();
  });
});
