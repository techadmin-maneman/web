// A redirect (packages/ui/router.tsx) puts the page's own address in place of the one shown, which is not another page
// opening: the console's frame leaves the focus where it is for one (apps/ops/src/frame/Shell.tsx), and moves it
// to the heading for a link's move.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenHead } from "../../packages/ui/ScreenHead.tsx";
import { go, redirect, wasRedirected } from "../../packages/ui/router.tsx";

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("a move between pages", () => {
  it("is a redirect when the page's own address takes the place of the one shown", () => {
    redirect("/tasks");
    expect(window.location.pathname).toBe("/tasks");
    expect(wasRedirected()).toBe(true);
  });

  it("is another page opening when a link moves", () => {
    redirect("/tasks");
    go("/clients");
    expect(window.location.pathname).toBe("/clients");
    expect(wasRedirected()).toBe(false);
  });
});

describe("the arrow drawn at a page’s head", () => {
  const press = (init: MouseEventInit = {}) => {
    const page = document.createElement("div");
    const root = createRoot(page);
    act(() => {
      root.render(createElement(ScreenHead, { size: "page", title: "Service visit", back: "/visits" }));
    });
    document.body.append(page);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
    page.querySelector("a")?.dispatchEvent(click);
    page.remove();
    return click.defaultPrevented;
  };

  it("goes back on a plain click, to its own address where there is no page beneath", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.history.replaceState(null, "", "/visits/1");
    const entries = window.history.length;
    expect(press()).toBe(true);
    expect(window.location.pathname).toBe("/visits");
    expect(window.history.length).toBe(entries);
  });

  it("leaves a click that asks for a new tab to the browser", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.history.replaceState(null, "", "/visits/1");
    expect(press({ ctrlKey: true })).toBe(false);
    expect(window.location.pathname).toBe("/visits/1");
  });
});
