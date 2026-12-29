// The client app's before and after (apps/app/src/photos/PhotoCompare.tsx): a change of angle keeps the photographs that
// leave as they are, and a side with no photograph of an angle is blank, never the other visit's.

import { readFileSync } from "node:fs";
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { photos } from "../../apps/app/src/content.ts";
import { PhotoCompare } from "../../apps/app/src/photos/PhotoCompare.tsx";

vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: () => undefined }));

const taken = (visit: string, ...angles: string[]) => ({
  visit_id: visit,
  date: visit === "first" ? "2026-11-20" : "2026-12-22",
  type: visit === "first" ? "first_fit" : "service",
  photos: { before: [], after: angles.map((angle) => ({ angle, url: `/${visit}/${angle}` })) },
});

it("keeps the photographs that leave, and leaves a side with none blank", () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const visits = [taken("latest", "front", "top"), taken("first", "front")];
  act(() => {
    root.render(
      createElement(PhotoCompare, {
        visits: visits as unknown as ComponentProps<typeof PhotoCompare>["visits"],
        relink: { failed: vi.fn(), reload: vi.fn() },
      }),
    );
  });
  const drawn = () => [...page.querySelectorAll("img")];
  const front = drawn();
  expect(front.map((each) => each.getAttribute("src"))).toEqual(["/latest/front", "/first/front"]);
  act(() => {
    [...page.querySelectorAll("button")].find((each) => each.textContent === photos.angles.top)?.click();
  });
  expect(drawn().slice(0, 2)).toEqual(front);
  expect(drawn()[0]).toBe(front[0]);
  expect(drawn().map((each) => each.getAttribute("src"))).toEqual(["/latest/front", "/first/front", "/latest/top"]);
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
  // jsdom draws no style: the blank side's ground is read from its rule.
  const css = readFileSync("apps/app/src/photos/compare.module.css", "utf8");
  expect(css).toMatch(/\.later,\s*\.earlier \{\s*background: var\(--ui-shade\);/);
});
