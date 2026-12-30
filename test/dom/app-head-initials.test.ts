// The client's initials in the head (apps/app/src/frame/Shell.tsx): the API's own, as the link's name says them and
// Profile shows them, whatever the name is made of.

import { act, createElement, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { home } from "../../apps/app/src/content.ts";
import { Shell } from "../../apps/app/src/frame/Shell.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { initialsOf } from "../../src/lib/names.ts";

it.each(["Rohit Malhotra", "Rohit Kumar Malhotra", "Rohit", "रोहित मल्होत्रा"])(
  "are the same as the link says: %s",
  (name) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const initials = initialsOf(name);
    const session = { me: { name, initials, alerts: [] }, offline: false } as unknown as ContextType<
      typeof SessionContext
    >;
    const page = document.createElement("div");
    const root = createRoot(page);
    act(() => {
      const shell = createElement(Shell, { header: { kind: "home" }, tab: "/", children: null });
      root.render(createElement(SessionContext, { value: session }, shell));
    });
    expect(page.querySelector(`[aria-label="${home.profile(initials)}"]`)?.textContent).toBe(initials);
    act(() => {
      root.unmount();
    });
  },
);
