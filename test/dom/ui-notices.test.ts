// What a page says where it stands (packages/ui): a notice and its one act, a line beside its own row, what comes in
// the place of a loading shape, and the banner, the outcome and the failure screen, as a screen reader and a press
// meet them.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Banner } from "../../packages/ui/Banner.tsx";
import { Broken } from "../../packages/ui/Broken.tsx";
import { InlineMessage } from "../../packages/ui/InlineMessage.tsx";
import { Notice } from "../../packages/ui/Notice.tsx";
import { Outcome } from "../../packages/ui/Outcome.tsx";
import { Loading, PanelFailed } from "../../packages/ui/States.tsx";

let page: HTMLDivElement;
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
  vi.useRealTimers();
  Reflect.deleteProperty(Element.prototype, "animate");
});

function draw(element: ReactElement) {
  act(() => {
    root.render(element);
  });
}

const alertText = () => page.querySelector('[role="alert"]')?.textContent;

describe("a notice", () => {
  const act1 = (onPress: () => void) => ({ label: "Check the number", onPress });

  it("says its words at once where it is live, and never its button with them", () => {
    draw(createElement(Notice, { live: true, title: "The link didn’t go", action: act1(vi.fn()) }, "Refused."));
    expect(alertText()).toBe("The link didn’t goRefused.");
  });

  it("is not said where a page opens with it", () => {
    draw(createElement(Notice, { tone: "warning" }, "No pay grade yet."));
    expect(alertText()).toBeUndefined();
  });

  it("does its one act on a press", () => {
    const pressed = vi.fn();
    draw(createElement(Notice, { title: "The link didn’t go", action: act1(pressed) }));
    act(() => {
      page.querySelector("button")?.click();
    });
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("is a heading at the level it is given", () => {
    draw(createElement(Notice, { title: "Alerts", level: 2 }, "Alcohol wipes irritate the scalp."));
    expect(page.querySelector("h2")?.textContent).toBe("Alerts");
  });
});

describe("a line beside its own row", () => {
  it("tells an error from a change saved by its icon, and draws none for a note", () => {
    const icon = (tone: "error" | "saved" | "note") => {
      draw(createElement(InlineMessage, { tone, children: "Saved" }));
      return page.querySelector("path")?.getAttribute("d");
    };
    const [wrong, saved, note] = [icon("error"), icon("saved"), icon("note")];
    expect(wrong).toBeTruthy();
    expect(saved).toBeTruthy();
    expect(wrong).not.toBe(saved);
    expect(note).toBeUndefined();
  });
});

describe("what comes in a loading shape’s place", () => {
  /** What was faded in, by its words. */
  function watchFades(): string[] {
    const faded: string[] = [];
    Reflect.set(Element.prototype, "animate", function (this: Element) {
      faded.push(this.textContent);
    });
    return faded;
  }
  const panel = (loaded: boolean) =>
    createElement(
      "section",
      null,
      createElement("h2", null, "Payments"),
      loaded ? createElement("p", null, "Rs. 2,000") : createElement(Loading),
    );

  it("fades in alone, the title about it left as it was", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const faded = watchFades();
    draw(panel(false));
    vi.setSystemTime(Date.now() + 250);
    draw(panel(true));
    await Promise.resolve();
    expect(faded).toEqual(["Rs. 2,000"]);
  });

  it("is simply there where the answer came before the shape was seen", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const faded = watchFades();
    draw(panel(false));
    vi.setSystemTime(Date.now() + 100);
    draw(panel(true));
    await Promise.resolve();
    expect(faded).toEqual([]);
  });

  it("fades in where the whole panel gave way", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const faded = watchFades();
    draw(createElement("main", null, createElement("div", { key: "waiting" }, createElement(Loading))));
    vi.setSystemTime(Date.now() + 250);
    draw(createElement("main", null, createElement("article", { key: "come" }, "The client")));
    await Promise.resolve();
    expect(faded).toEqual(["The client"]);
  });
});

describe("data that did not come", () => {
  it("is said in one line, its reference and its button left out of what is said", () => {
    draw(createElement(PanelFailed, { onRetry: vi.fn(), requestId: "7f2a41c0-5b6c" }));
    expect(alertText()).toBe(page.querySelector("p")?.textContent);
    expect(alertText()).not.toContain("7f2a41c0");
    expect(page.textContent).toContain("7f2a41c0");
  });
});

describe("a failure screen", () => {
  it("says what happened at once, its main way on last", () => {
    const main = createElement("button", { type: "button" }, "Reload");
    const other = createElement("a", { href: "/" }, "Home");
    draw(createElement(Broken, { title: "This page stopped working.", level: 1, main, other }));
    expect(alertText()).toBe("This page stopped working.");
    expect(page.querySelector("h1")).not.toBeNull();
    expect([...page.querySelectorAll("a, button")].map((way) => way.textContent)).toEqual(["Home", "Reload"]);
  });
});

describe("a banner and an outcome", () => {
  it("says a banner’s words in the role it is given, its button not with them", () => {
    const action = createElement("button", { type: "button" }, "Update");
    draw(createElement(Banner, { tone: "navy", icon: "M0 0", role: "status", action, children: "No signal" }));
    expect(page.querySelector('[role="status"]')?.textContent).toBe("No signal");
  });

  it("draws a tick only for what was done", () => {
    draw(createElement(Outcome, { state: "done", title: "Sat 26 Dec" }));
    expect(page.querySelector("svg")).not.toBeNull();
    draw(createElement(Outcome, { state: "closed", title: "Visit cancelled" }));
    expect(page.querySelector("svg")).toBeNull();
  });
});
