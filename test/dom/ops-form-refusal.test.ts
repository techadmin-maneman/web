// A form's refusal (packages/ui/Refusal.tsx): said above its buttons, or at the box it names and told to a
// screen reader, and one that says what was acted on had changed reads the page again either way.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refused, RefusedPress } from "../../packages/ui/Refusal.tsx";
import { changed, UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { SAID } from "../../packages/ui/words.ts";
import { drawMessages } from "./draw-messages.ts";

const ERRORS = { place_id: changed("Unknown place."), note: "Say what happened.", failed: "That didn’t save." };

let page: HTMLDivElement;
let root: Root;
let refresh: ReturnType<typeof vi.fn<(note: string | null) => void>>;
/** What was brought into view, in order. */
let shown: Element[];

beforeEach(() => {
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  refresh = vi.fn<(note: string | null) => void>();
  shown = [];
  Reflect.set(Element.prototype, "scrollIntoView", function (this: Element) {
    shown.push(this);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

function draw(fields: readonly string[], boxes: readonly string[]) {
  const refusal = createElement(Refused, {
    errors: ERRORS,
    failed: { code: "invalid_request", fields },
    boxes,
  });
  act(() => {
    const marked = (name: string) => createElement("p", null, createElement("input", { name, "aria-invalid": true }));
    const form = createElement("div", null, marked("its own"), createElement("div", null, refusal));
    root.render(createElement(PageRefresh.Provider, { value: refresh }, marked("another form's"), form));
  });
}

describe("a form's refusal", () => {
  it("is said in the form when no box drawn names it", () => {
    draw(["note"], ["place_id"]);
    expect(page.textContent).toBe("Say what happened.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is left to its box when its box says it, which takes the keyboard", () => {
    draw(["note"], ["note"]);
    expect(page.querySelector("[role=alert]")).toBeNull();
    expect(page.textContent).toBe("");
    expect(document.activeElement).toBe(page.querySelector("[name='its own']"));
  });

  it("is brought into view: its own line, or the box it names", () => {
    draw(["note"], []);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.contains(page.querySelector("[role=alert]"))).toBe(true);
    draw(["note"], ["note"]);
    expect(shown.at(-1)).toBe(page.querySelector("[name='its own']"));
  });

  it.each([
    ["at its box", ["place_id"]],
    ["in the form", []],
  ])("reads the page again when what it names had changed, said %s", (_, boxes) => {
    draw(["place_id"], boxes);
    expect(refresh).toHaveBeenCalledWith("Unknown place.");
  });
});

describe("one press refused, outside a form", () => {
  drawMessages();

  it("reads the page again where it had changed, for the frame to say, and says nothing at the foot", () => {
    act(() => {
      const press = createElement(RefusedPress, { said: "Unknown place." });
      root.render(createElement(PageRefresh.Provider, { value: refresh }, press));
    });
    expect(page.textContent).toBe("");
    expect(document.querySelector("[data-messages] [role=alert]")).toBeNull();
    expect(refresh).toHaveBeenCalledWith("Unknown place.");
  });

  it("sends it again from the message, once", () => {
    const again = vi.fn();
    act(() => {
      root.render(createElement(RefusedPress, { said: "That didn’t save.", again }));
    });
    const button = document.querySelector<HTMLElement>("[data-messages] button");
    act(() => {
      button?.click();
      button?.click();
    });
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("offers a look at the page, never a second go, at one that may have gone through", () => {
    const again = vi.fn();
    const button = () => document.querySelector<HTMLElement>("[data-messages] button");
    const press = createElement(RefusedPress, { said: UNCONFIRMED, row: "Store room", again });
    act(() => {
      root.render(createElement(PageRefresh.Provider, { value: refresh }, press));
    });
    expect(document.querySelector("[data-messages] [role=alert]")?.textContent).toContain(UNCONFIRMED);
    expect(button()?.textContent).toBe(SAID.check);
    act(() => {
      button()?.click();
    });
    expect(refresh).toHaveBeenCalledExactlyOnceWith(null);
    // Where nothing can read the page again, no button at all.
    act(() => {
      root.render(createElement(RefusedPress, { said: UNCONFIRMED, again }));
    });
    expect(document.querySelector("[data-messages] [role=alert]")?.textContent).toContain(UNCONFIRMED);
    expect(button()).toBeNull();
    expect(again).not.toHaveBeenCalled();
  });

  it("goes as its row is pressed again, and outlives the page it was said on", () => {
    const failed = () => {
      act(() => {
        root.render(createElement(RefusedPress, { said: "That didn’t save.", again: vi.fn() }));
      });
    };
    const cleared = () => {
      act(() => {
        root.render(null);
      });
      return document.querySelector("[data-messages] [role=alert]") === null;
    };
    failed();
    expect(cleared()).toBe(true);
    failed();
    window.history.pushState(null, "", "/elsewhere");
    expect(cleared()).toBe(false);
    window.history.back();
  });

  it("names the row pressed, and offers no second try at a record that had changed", () => {
    act(() => {
      const press = createElement(RefusedPress, { said: "Unknown place.", row: "Store room", again: vi.fn() });
      root.render(createElement(PageRefresh.Provider, { value: refresh }, press));
    });
    expect(refresh).toHaveBeenCalledWith("Store room: Unknown place.");
    expect(document.querySelector("[data-messages] [role=alert]")).toBeNull();
  });
});
