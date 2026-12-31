// A busy button (packages/ui/Button.tsx) does nothing on a second tap: it neither acts again nor, as a submit
// button, sends its form again. In the console a button that names an icon draws it alone, its words still its name
// (docs/decisions/0460-the-main-act-in-words.md).

import { act, createElement, type SyntheticEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTION_ICONS } from "../../packages/brand/action-icons.ts";
import { Button, ButtonLink } from "../../packages/ui/Button.tsx";
import { IconActions } from "../../packages/ui/icon-actions.ts";
import { SHOWS_AFTER } from "../../packages/ui/useLate.ts";
import { VisuallyHidden } from "../../packages/ui/VisuallyHidden.tsx";

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

function tap(): void {
  act(() => {
    page.querySelector("button")?.click();
  });
}

/** A form with one submit button, and how many times it has been sent. */
function form(busy: boolean): { sent: () => number } {
  let sent = 0;
  const send = (event: SyntheticEvent) => {
    event.preventDefault();
    sent += 1;
  };
  act(() => {
    root.render(
      createElement(
        "form",
        { onSubmit: send },
        createElement(Button, { variant: "primary", size: "action", type: "submit", busy }, "Send"),
      ),
    );
  });
  return { sent: () => sent };
}

/** A button that counts its taps. */
function counting(busy: boolean): { taps: () => number } {
  let taps = 0;
  const onClick = () => {
    taps += 1;
  };
  act(() => {
    root.render(createElement(Button, { variant: "primary", size: "action", busy, onClick }, "Pay"));
  });
  return { taps: () => taps };
}

describe("a busy button", () => {
  it("does not send its form again", () => {
    const { sent } = form(true);
    tap();
    expect(sent()).toBe(0);
  });

  it("does not act on a second tap", () => {
    const { taps } = counting(true);
    tap();
    expect(taps()).toBe(0);
  });
});

describe("a busy button's words", () => {
  const WORDS = { variant: "primary", busyLabel: "Saving" } as const;
  const draw = (busy: boolean) => {
    act(() => {
      root.render(createElement(Button, { ...WORDS, busy }, "Save"));
    });
  };
  const said = () => page.querySelector("button")?.textContent;
  /** The words that hold their room, unseen, beside those showing. */
  const held = () => page.querySelector("[data-words]")?.getAttribute("data-words");

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("are its own until the wait is long enough to see, then its busy ones, said busy from the first moment", () => {
    draw(true);
    expect(said()).toBe("Save");
    expect(page.querySelector("button")?.getAttribute("aria-busy")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(SHOWS_AFTER);
    });
    expect(said()).toBe("Saving");
    draw(false);
    expect(said()).toBe("Save");
  });

  it("hold the room of whichever is not showing, so its width never changes", () => {
    draw(false);
    expect([said(), held()]).toEqual(["Save", "Saving"]);
    draw(true);
    act(() => {
      vi.advanceTimersByTime(SHOWS_AFTER);
    });
    expect([said(), held()]).toEqual(["Saving", "Save"]);
  });

  it("are its own beside the spinner where it has no others", () => {
    act(() => {
      root.render(createElement(Button, { variant: "secondary", busy: true }, "Send"));
      vi.advanceTimersByTime(SHOWS_AFTER);
    });
    expect(said()).toBe("Send");
  });
});

describe("a button that is not busy", () => {
  it("sends its form", () => {
    const { sent } = form(false);
    tap();
    expect(sent()).toBe(1);
  });

  it("acts on a tap", () => {
    const { taps } = counting(false);
    tap();
    expect(taps()).toBe(1);
  });
});

/** A button that names an icon, in the console or out of it. */
function drawn(inConsole: boolean, button: ReturnType<typeof createElement>): HTMLButtonElement {
  act(() => {
    root.render(createElement(IconActions.Provider, { value: inConsole }, button));
  });
  const found = page.querySelector("button");
  if (found === null) throw new Error("no button drawn");
  return found;
}

/** The words drawn in the button's own line, as against those inside its icon or its hidden name. */
const seen = (button: HTMLButtonElement) =>
  [...button.querySelectorAll(':scope > [class*="words"]')].map((each) => each.textContent).join("");

describe("a button that names an icon", () => {
  const save = createElement(Button, { variant: "secondary", size: "small", icon: ACTION_ICONS.check }, "Save");

  it.each(["primary", "gold", "destructive"] as const)(
    "in the console says its words when it is %s, with no icon",
    (variant) => {
      const button = drawn(true, createElement(Button, { variant, icon: ACTION_ICONS.check }, "Save"));
      expect(button.querySelector("svg")).toBeNull();
      expect(seen(button)).toBe("Save");
      expect(button.dataset.tip).toBeUndefined();
    },
  );

  it("in the console is its icon, a main act too, where its words are put away", () => {
    const send = createElement(Button, { variant: "primary", words: false, icon: ACTION_ICONS.send }, "Send");
    const button = drawn(true, send);
    expect(button.querySelector("svg")).not.toBeNull();
    expect(seen(button)).toBe("");
    expect(button.textContent).toBe("Send");
    expect(button.dataset.tip).toBe("Send");
  });

  it("in the console says its words where it is asked to", () => {
    const button = drawn(
      true,
      createElement(Button, { variant: "secondary", words: true, icon: ACTION_ICONS.x }, "Cancel"),
    );
    expect(seen(button)).toBe("Cancel");
    expect(button.querySelector("svg")).toBeNull();
  });

  it("in the console draws its icon alone, its words its name and its hover label", () => {
    const button = drawn(true, save);
    expect(button.querySelector("svg")).not.toBeNull();
    expect(seen(button)).toBe("");
    expect(button.textContent).toBe("Save");
    expect(button.dataset.tip).toBe("Save");
  });

  it("in the console stays its icon while it is on, filled", () => {
    const look = (chosen: boolean) => {
      act(() => {
        root.render(
          createElement(
            IconActions.Provider,
            { value: true },
            createElement(Button, { variant: "secondary", icon: ACTION_ICONS.x, chosen }, "Not a client"),
          ),
        );
      });
      const button = page.querySelector("button");
      return { drawn: button?.querySelector("svg") !== null, tip: button?.dataset.tip, look: button?.className };
    };
    const [off, on] = [look(false), look(true)];
    expect(on).toMatchObject({ drawn: true, tip: off.tip });
    expect(on.look).not.toBe(off.look);
  });

  it("elsewhere keeps its words beside its icon, with no hover label", () => {
    const button = drawn(false, save);
    expect(seen(button)).toBe("Save");
    expect(button.dataset.tip).toBeUndefined();
  });

  it("takes its aria-label for its hover label, where that names what it acts on", () => {
    const remove = createElement(
      Button,
      { variant: "secondary", size: "small", icon: ACTION_ICONS.trash, "aria-label": "Remove the 12 Nov visit" },
      "Remove",
    );
    expect(drawn(true, remove).dataset.tip).toBe("Remove the 12 Nov visit");
  });

  it("shows on hover only the words a person would have seen, not those for a screen reader", () => {
    const take = createElement(
      Button,
      { variant: "secondary", size: "small", icon: ACTION_ICONS.handGrab },
      "Take",
      createElement(VisuallyHidden, null, " · a call to make"),
    );
    const button = drawn(true, take);
    expect(button.dataset.tip).toBe("Take");
    expect(button.textContent).toBe("Take · a call to make");
  });

  it("that cannot act yet stays reachable in the console, said unavailable, and does nothing on a tap", () => {
    let taps = 0;
    const waiting = createElement(
      Button,
      { variant: "primary", size: "small", icon: ACTION_ICONS.check, disabled: true, onClick: () => (taps += 1) },
      "Save",
    );
    const button = drawn(true, waiting);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    act(() => {
      button.click();
    });
    expect(taps).toBe(0);
    expect(drawn(false, waiting).disabled).toBe(true);
  });

  it("in words with no icon does the same while it cannot act yet", () => {
    let taps = 0;
    const waiting = createElement(
      Button,
      { variant: "secondary", words: true, disabled: true, onClick: () => (taps += 1) },
      "Withdraw",
    );
    const button = drawn(true, waiting);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    act(() => {
      button.click();
    });
    expect(taps).toBe(0);
    expect(drawn(false, waiting).disabled).toBe(true);
  });
});

describe("a link drawn as a button", () => {
  /** The link, and whether a tap on it would have gone anywhere. */
  function tapped(busy: boolean, off?: true): boolean {
    const look = { variant: "gold", href: "https://maneman.test/", busy, "aria-disabled": off } as const;
    act(() => {
      root.render(createElement(ButtonLink, look, "WhatsApp"));
    });
    const press = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      // jsdom goes nowhere itself: what the link made of the press is all there is to see.
      page.querySelector("a")?.dispatchEvent(press);
    });
    return !press.defaultPrevented;
  }

  it("goes nowhere while it is busy, is said busy, and keeps the keyboard", () => {
    expect(tapped(true)).toBe(false);
    const link = page.querySelector("a");
    expect(link?.getAttribute("aria-busy")).toBe("true");
    link?.focus();
    expect(tapped(false)).toBe(true);
    expect(document.activeElement).toBe(link);
    expect(link?.hasAttribute("aria-busy")).toBe(false);
  });

  it.each([
    ["waits", true, undefined],
    ["is off", false, true],
  ] as const)("has no address to open while it %s, and is still a link the keyboard reaches", (_, busy, off) => {
    expect(tapped(busy, off)).toBe(false);
    const link = page.querySelector("a");
    expect(["href", "role", "tabindex", "aria-disabled"].map((name) => link?.getAttribute(name) ?? null)).toEqual([
      ...[null, "link", "0", "true"],
    ]);
    expect(tapped(false)).toBe(true);
    expect(link?.getAttribute("href")).toBe("https://maneman.test/");
  });
});
