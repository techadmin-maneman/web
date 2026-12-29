// The decision queue (packages/ui/DecisionQueue.tsx): a decided item slides out and is gone, the count falls at once, and
// the keyboard goes to the next item, or to the title where none is left.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DecisionQueue } from "../../packages/ui/DecisionQueue.tsx";

interface Asked {
  readonly id: string;
}

const itemsOf = (ids: string): readonly Asked[] => ids.split(" ").map((id) => ({ id }));

let root: Root;
let host: HTMLElement;
/** What ends each slide begun, in the order they began; none where the test's browser cannot move things. */
let slides: (() => void)[];
let brought: Element[];

beforeEach(() => {
  slides = [];
  brought = [];
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Reflect.set(Element.prototype, "scrollIntoView", function (this: Element) {
    brought.push(this);
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  vi.unstubAllGlobals();
});

/** From here a slide lasts until the test ends it. */
function slidesTakeTime(): void {
  Reflect.set(Element.prototype, "animate", () => {
    const sliding: { onfinish: (() => void) | null } = { onfinish: null };
    slides.push(() => sliding.onfinish?.());
    return sliding;
  });
}

const endSlide = (nth: number) => {
  act(() => {
    slides[nth]?.();
  });
};

/** What takes each item out, as its caller holds it from the first time it was drawn. */
const decides = new Map<string, () => void>();

function draw(ids: string): void {
  decides.clear();
  const item = ({ id }: Asked, decided: () => void): ReactNode => {
    if (!decides.has(id)) decides.set(id, decided);
    return createElement("button", { type: "button", onClick: decided }, id);
  };
  act(() => {
    root.render(
      createElement(DecisionQueue<Asked>, {
        titleId: "queue",
        title: "To decide",
        items: itemsOf(ids),
        rowKind: "case",
        empty: "None waits",
        children: item,
      }),
    );
  });
}

const rows = () => [...host.querySelectorAll("li")];
const words = () => rows().map((row) => row.textContent);
const row = (id: string) => host.querySelector<HTMLElement>(`#case-${id}`);
const button = (id: string) => row(id)?.querySelector("button");
const title = () => host.querySelector("h2");
const count = () => host.querySelector("[data-panel-head]")?.textContent.replace("To decide", "");

/** Pressed by the keyboard, which is on it. */
function press(id: string): void {
  act(() => {
    button(id)?.focus();
    button(id)?.click();
  });
}

describe("an item decided", () => {
  it.each([
    ["the first of three", "A B C", "A", "B"],
    ["one in the middle", "A B C", "B", "C"],
    ["the last, to the one before it", "A B C", "C", "B"],
  ])("hands the keyboard to the next: %s", (_, ids, decided, next) => {
    draw(ids);
    press(decided);
    expect(row(decided)).toBeNull();
    expect(document.activeElement).toBe(row(next));
  });

  it("hands it on from the one it was in where two are decided in one paint", () => {
    draw("A B C D");
    act(() => {
      button("A")?.focus();
      decides.get("A")?.();
      decides.get("D")?.();
    });
    expect(document.activeElement).toBe(row("B"));
  });

  it.each([
    ["one joins ahead of it", "N A B C", "N A B C"],
    ["the one ahead of it goes", "B C", "B C"],
    ["both, so it has none and stands first", "N B C", "B N C"],
  ])("stays beneath its neighbour on its way out as the list is read again: %s", (_, read, shown) => {
    slidesTakeTime();
    draw("A B C");
    press("B");
    draw(read);
    expect(words()).toEqual(shown.split(" "));
  });

  it("keeps two on their way out in their order, whichever was decided first", () => {
    slidesTakeTime();
    draw("A B C D");
    press("C");
    press("B");
    draw("N A D");
    expect(words()).toEqual(["N", "A", "B", "C", "D"]);
  });

  it("hands it to the title where none is left, and the line for none is said", () => {
    draw("A");
    press("A");
    expect(document.activeElement).toBe(title());
    expect(host.textContent).toContain("None waits");
  });

  it("stays in its place until it has slid out, out of reach, and the count falls at once", () => {
    slidesTakeTime();
    draw("A B C");
    press("B");
    expect(words()).toEqual(["A", "B", "C"]);
    expect(row("B")?.hasAttribute("inert")).toBe(true);
    expect(count()).toContain("2");
    expect(document.activeElement).toBe(row("C"));
    endSlide(0);
    expect(words()).toEqual(["A", "C"]);
  });

  it("goes before the line for none is shown", () => {
    slidesTakeTime();
    draw("A");
    press("A");
    expect(host.textContent).not.toContain("None waits");
    endSlide(0);
    expect(host.textContent).toContain("None waits");
  });

  it("leaves the keyboard where it was taken meanwhile", () => {
    const search = document.body.appendChild(document.createElement("input"));
    draw("A B");
    search.focus();
    act(() => decides.get("A")?.());
    expect(document.activeElement).toBe(search);
    search.remove();
  });

  it("does not come back, nor is it cut short or drawn twice, as the list is read again", () => {
    slidesTakeTime();
    draw("A B C");
    press("B");
    draw("A B C");
    expect(words()).toEqual(["A", "B", "C"]);
    draw("A C");
    expect(words()).toEqual(["A", "B", "C"]);
    endSlide(0);
    expect(words()).toEqual(["A", "C"]);
    draw("A B C");
    expect(words()).toEqual(["A", "C"]);
    expect(slides).toHaveLength(1);
  });

  it("goes by itself, whichever of two slides ends first", () => {
    slidesTakeTime();
    draw("A B C D");
    press("A");
    press("C");
    expect(words()).toEqual(["A", "B", "C", "D"]);
    expect(document.activeElement).toBe(row("D"));
    endSlide(0);
    expect(words()).toEqual(["B", "C", "D"]);
    endSlide(1);
    expect(words()).toEqual(["B", "D"]);
  });

  it("passes over one decided with it", () => {
    draw("A B C");
    act(() => {
      button("A")?.focus();
      decides.get("B")?.();
      decides.get("A")?.();
    });
    expect(words()).toEqual(["C"]);
    expect(document.activeElement).toBe(row("C"));
  });
});

describe("where the page stands", () => {
  const isAt = (top: number) => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 300, 900));
  };
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("brings the next one's top into view once the gap has closed, and not before", () => {
    slidesTakeTime();
    draw("A B");
    isAt(-400);
    press("A");
    expect(brought).toEqual([]);
    endSlide(0);
    expect(brought).toEqual([row("B")]);
  });

  it("brings it out from under a bar the page scrolls beneath", () => {
    slidesTakeTime();
    host.style.overflowY = "auto";
    vi.spyOn(host, "scrollHeight", "get").mockReturnValue(2000);
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 56, 300, 700));
    draw("A B C");
    isAt(30);
    press("A");
    endSlide(0);
    expect(brought).toEqual([row("B")]);
    isAt(56);
    press("B");
    endSlide(1);
    expect(brought).toHaveLength(1);
  });

  it("does not move where its top is in view, nor where the keyboard has gone on", () => {
    slidesTakeTime();
    draw("A B C");
    isAt(40);
    press("A");
    endSlide(0);
    isAt(-400);
    press("B");
    title()?.focus();
    endSlide(1);
    expect(brought).toEqual([]);
  });
});

describe("a list read again without an item", () => {
  it("takes it off at once, and hands the keyboard on where it was in it", () => {
    slidesTakeTime();
    draw("A B C");
    act(() => {
      button("B")?.focus();
    });
    draw("A C");
    expect(words()).toEqual(["A", "C"]);
    expect(document.activeElement).toBe(row("C"));
    expect(slides).toEqual([]);
  });

  it("leaves the keyboard alone where it was in another", () => {
    draw("A B C");
    act(() => {
      button("A")?.focus();
    });
    draw("A C");
    expect(document.activeElement).toBe(button("A"));
  });
});
