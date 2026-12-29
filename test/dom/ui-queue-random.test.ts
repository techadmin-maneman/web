// The decision queue (packages/ui/DecisionQueue.tsx), decided and read again by chance, the same for each seed, while
// slides end in any order: it holds what was last read less what was decided, once each, each on its way out beneath its
// neighbour, and never loses the keyboard.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DecisionQueue } from "../../packages/ui/DecisionQueue.tsx";

const IDS = ["A", "B", "C", "D", "E", "F"];
const EMPTY = "None waits";

let root: Root;
let host: HTMLElement;
let search: HTMLInputElement;
/** Each item on its way out, with what ends its slide. */
let sliding: Map<string, () => void>;

beforeEach(() => {
  sliding = new Map();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  Reflect.set(Element.prototype, "animate", function (this: Element) {
    const slide: { onfinish: (() => void) | null } = { onfinish: null };
    sliding.set(this.id.replace("case-", ""), () => slide.onfinish?.());
    return slide;
  });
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
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  vi.unstubAllGlobals();
});

/** What takes an item out, as its caller holds it, wherever the keyboard is. */
const decides = new Map<string, () => void>();

function draw(ids: readonly string[]): void {
  const item = ({ id }: { readonly id: string }, decided: () => void): ReactNode => {
    decides.set(id, decided);
    return createElement("button", { type: "button", onClick: decided }, id);
  };
  act(() => {
    root.render(
      createElement(DecisionQueue<{ readonly id: string }>, {
        ...{ titleId: "queue", title: "To decide", rowKind: "case", empty: EMPTY },
        ...{ items: ids.map((id) => ({ id })), children: item },
      }),
    );
  });
}

const rows = () => [...host.querySelectorAll("li")];
const named = (those: readonly Element[]) => those.map((row) => row.textContent);
const isOut = (row: Element) => row.hasAttribute("inert");

it.each(Array.from({ length: 60 }, (_, nth) => nth + 1))("keeps its items and the keyboard: seed %i", (seed) => {
  let at = seed;
  /** A number below `most`, the same for the same seed. */
  const pick = (most: number): number => {
    at = (at * 48_271) % 2_147_483_647;
    return at % most;
  };
  let read = IDS.slice(0, 1 + pick(4));
  const decided = new Set<string>();
  /** Those drawn ahead of each as it was decided. */
  const ahead = new Map<string, readonly string[]>();
  const decide = (id: string) => {
    decided.add(id);
    const drawn = named(rows());
    ahead.set(id, drawn.slice(0, drawn.indexOf(id)));
  };
  const did: string[] = [`read ${read.join("")}`];
  draw(read);
  for (let step = 0; step < 30; step += 1) {
    const waiting = read.filter((id) => !decided.has(id));
    const one = waiting[pick(waiting.length || 1)];
    const wasInQueue = host.contains(document.activeElement);
    const doing = pick(7);
    if (doing <= 1 && one !== undefined) {
      did.push(`pressed ${one}`);
      decide(one);
      act(() => {
        const button = host.querySelector<HTMLElement>(`#case-${one} button`);
        button?.focus();
        button?.click();
      });
      expect(host.contains(document.activeElement), did.join("; ")).toBe(true);
    } else if (doing === 2 && one !== undefined) {
      did.push(`${one} decided, the keyboard on the search`);
      decide(one);
      act(() => {
        search.focus();
        decides.get(one)?.();
      });
      expect(document.activeElement, did.join("; ")).toBe(search);
    } else if (doing === 3) {
      read = IDS.filter(() => pick(3) > 0);
      did.push(`read ${read.join("")}`);
      draw(read);
      expect(host.contains(document.activeElement), did.join("; ")).toBe(wasInQueue);
    } else if (doing === 4 && one !== undefined) {
      did.push(`the keyboard on ${one}`);
      act(() => {
        host.querySelector<HTMLElement>(`#case-${one} button`)?.focus();
      });
    } else if (doing === 5 && one !== undefined && waiting.length > 1) {
      const other = waiting.filter((id) => id !== one)[pick(waiting.length - 1)] ?? one;
      did.push(`${one}, the keyboard in it, and ${other} decided at once`);
      decide(one);
      decide(other);
      act(() => {
        host.querySelector<HTMLElement>(`#case-${one} button`)?.focus();
        decides.get(one)?.();
        decides.get(other)?.();
      });
      const left = waiting.filter((id) => id !== other);
      const next = left[left.indexOf(one) + 1] ?? left[left.indexOf(one) - 1];
      expect(document.activeElement?.closest("li")?.textContent, did.join("; ")).toBe(next);
    } else {
      const ends = [...sliding.keys()][pick(sliding.size || 1)];
      if (ends === undefined) continue;
      did.push(`${ends} slid out`);
      act(() => {
        sliding.get(ends)?.();
      });
      sliding.delete(ends);
    }
    const told = did.join("; ");
    const still = read.filter((id) => !decided.has(id));
    expect(named(rows().filter((row) => !isOut(row))), told).toEqual(still);
    expect(named(rows().filter(isOut)).toSorted(), told).toEqual([...sliding.keys()].toSorted());
    // Between one on its way out and the nearest ahead of it still drawn stand only others on their way out.
    const drawn = named(rows());
    for (const id of sliding.keys()) {
      const beneath = ahead.get(id)?.findLast((each) => drawn.includes(each));
      const between = drawn.slice(beneath === undefined ? 0 : drawn.indexOf(beneath) + 1, drawn.indexOf(id));
      expect(drawn.indexOf(id), told).toBeGreaterThan(beneath === undefined ? -1 : drawn.indexOf(beneath));
      expect(
        between.filter((each) => !sliding.has(each)),
        told,
      ).toEqual([]);
    }
    // None left has no count, only its line.
    const count = host.querySelector("[data-panel-head]")?.textContent.replace(/\D/g, "");
    expect(count, told).toBe(still.length === 0 ? "" : String(still.length));
    expect(host.textContent.includes(EMPTY), told).toBe(rows().length === 0);
    expect(document.activeElement?.closest("[inert]"), told).toBeNull();
  }
});
