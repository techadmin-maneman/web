// A visit's photographs in the client app (apps/app/src/photos/PhotoRow.tsx): one whose link has run out says so and
// reads fresh links on a tap rather than opening, and an angle not taken is a blank block with nothing to press.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PhotoSet } from "../../apps/app/src/api.ts";
import { photos } from "../../apps/app/src/content.ts";
import { PhotoRow } from "../../apps/app/src/photos/PhotoRow.tsx";

const FRONT = { angle: "front", url: "/large", thumbnail_url: "/small", width: 900, height: 1200 } as const;
const heard = { onOpen: vi.fn(), failed: vi.fn(), reload: vi.fn() };

let page: HTMLDivElement;
let root: Root;
const press = () => {
  act(() => page.querySelector("button")?.click());
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  for (const each of Object.values(heard)) each.mockClear();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  const set: PhotoSet = { before: [], after: [FRONT] };
  act(() => {
    root.render(createElement(PhotoRow, { set, date: "2026-12-22", onOpen: heard.onOpen, relink: heard }));
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("draws the small copy and opens the large one, an angle not taken blank", () => {
  expect(page.querySelector("img")?.getAttribute("src")).toBe("/small");
  expect(page.querySelectorAll("button")).toHaveLength(1);
  press();
  expect(heard.onOpen.mock.calls[0]?.[0]).toMatchObject({ link: { url: "/large" } });
});

it("tells the page a link has run out, and reads fresh ones on a tap", () => {
  const name = page.querySelector("button")?.getAttribute("aria-label") ?? "";
  act(() => {
    page.querySelector("img")?.dispatchEvent(new Event("error"));
  });
  expect(heard.failed).toHaveBeenCalledTimes(1);
  expect(page.querySelector("button")?.textContent).toBe(photos.notLoaded(name));
  press();
  expect([heard.reload.mock.calls.length, heard.onOpen.mock.calls.length]).toEqual([1, 0]);
});
