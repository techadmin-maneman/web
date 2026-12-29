// A client's photographs, open in the console (apps/ops/src/clients/Photos.tsx): each keeps its own room where it did not
// come, and why is said beneath its row, each reason once.

import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Photos } from "../../apps/ops/src/clients/Photos.tsx";
import { clients } from "../../apps/ops/src/content.ts";

type Held = ComponentProps<typeof Photos>["photos"];

const taken = (angle: string, url: string | null, code: string | null) => ({
  photo: { id: angle, angle, phase: "after" },
  url,
  code,
});

it("says each reason once beneath the row, every photograph in its own room", () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const shown = [
    taken("front", "blob:front", null),
    taken("top", null, "not_permitted"),
    taken("left", null, "not_permitted"),
    taken("right", null, "unknown"),
  ];
  const visit = { date: "2026-12-22", type: null, technician: null };
  const state = {
    step: "open",
    view: { before: [], logged_at: "2026-12-22T06:30:00.000Z" },
    shown: [{ visit, shown }],
    waiting: [],
    tryOns: [],
    tried: null,
    fetching: false,
  };
  const photos = { state, open: vi.fn(), more: vi.fn(), lock: vi.fn() } as unknown as Held;
  act(() => {
    root.render(createElement(Photos, { photos, name: "Rohan Mehta" }));
  });
  const said = [...page.querySelectorAll("[role=alert] p")].map((each) => each.textContent);
  expect(said).toEqual([clients.photos.errors.not_permitted, clients.photos.errors.unknown]);
  expect(page.querySelectorAll("img")).toHaveLength(1);
  expect(page.querySelectorAll("[data-lost]")).toHaveLength(3);
  act(() => {
    root.unmount();
  });
  page.remove();
});
