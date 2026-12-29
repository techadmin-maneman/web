// The foot of a long list (packages/ui/TableTools.tsx's TableEnd), pressed, narrowed, cleared and read again by chance,
// the same for each seed: what it reads out is the last press's alone and true, and it never loses the keyboard.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TableEnd } from "../../packages/ui/TableTools.tsx";
import { useTableView, type Column, type TableView } from "../../packages/ui/useTableView.ts";
import { LIST_TOOLS } from "../../packages/ui/words.ts";

const COLUMNS: readonly Column<number>[] = [{ label: "Number" }];

let root: Root;
let host: HTMLElement;
let search: HTMLInputElement;
let view: TableView<number>;

function List({ rows, tell }: { rows: readonly number[]; tell: (view: TableView<number>) => void }) {
  const drawn = useTableView(rows, COLUMNS, { page: 2, search: (row) => (row % 2 === 0 ? "even" : "odd") });
  tell(drawn);
  return createElement(TableEnd<number>, { view: drawn });
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  host = document.body.appendChild(document.createElement("div"));
  search = document.body.appendChild(document.createElement("input"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  search.remove();
});

const draw = (count: number) => {
  act(() => {
    root.render(
      createElement(List, {
        rows: Array.from({ length: count }, (_, at) => at),
        tell: (drawn) => {
          view = drawn;
        },
      }),
    );
  });
};
const said = () => host.querySelector('[role="status"]')?.textContent ?? "";

it.each(Array.from({ length: 80 }, (_, nth) => nth + 1))(
  "says what was pressed and keeps the keyboard: seed %i",
  (seed) => {
    let at = seed;
    /** A number below `most`, the same for the same seed. */
    const pick = (most: number): number => {
      at = (at * 48_271) % 2_147_483_647;
      return at % most;
    };
    let count = 4 + pick(6);
    const did: string[] = [`read ${String(count)}`];
    draw(count);
    for (let step = 0; step < 30; step += 1) {
      const before = said();
      const doing = pick(6);
      const button = host.querySelector("button");
      if (doing <= 2 && button !== null) {
        did.push("pressed Show more");
        act(() => {
          button.focus();
          button.click();
        });
        expect(said(), did.join("; ")).toBe(LIST_TOOLS.pages.range(1, view.shown.length, view.matching));
        expect(host.contains(document.activeElement), did.join("; ")).toBe(true);
        continue;
      }
      if (doing === 5) {
        const narrows = !view.narrowed;
        did.push(narrows ? "narrowed" : "cleared");
        act(() => {
          search.focus();
          if (narrows) view.setSearch("odd");
          else view.clear();
        });
      } else {
        const wasOn = document.activeElement;
        const wasInFoot = host.contains(wasOn);
        count = Math.max(4, count + pick(5) - 2);
        did.push(`read ${String(count)}`);
        draw(count);
        if (wasInFoot) expect(host.contains(document.activeElement), did.join("; ")).toBe(true);
        else expect(document.activeElement, did.join("; ")).toBe(wasOn);
      }
      if (said() === "") continue;
      expect(said(), did.join("; ")).toBe(before);
      expect(said(), did.join("; ")).toBe(LIST_TOOLS.pages.range(1, view.shown.length, view.matching));
    }
  },
);
