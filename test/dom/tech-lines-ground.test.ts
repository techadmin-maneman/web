// The lines above every technician screen stand on the app's navy page, outside the white screen beneath them, and on
// the camera's dark: each draws in the light set wherever it stands, or its navy line turns gold and its red one pink.

import { readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NoSignal, StorageFull } from "../../apps/tech/src/frame/Banners.tsx";
import { UpdateReady } from "../../packages/ui/UpdateReady.tsx";
import { hexOf } from "../node/contrast.ts";

vi.mock(import("../../apps/tech/src/store/db.ts"), async (original) => ({
  ...(await original()),
  isStorageFull: () => true,
}));
vi.mock(import("@maneman/web-kit/sw-update"), async (original) => ({ ...(await original()), updateReady: () => true }));

const STYLES = ["packages/brand/tokens.css", "apps/tech/src/styles/look.css"];

beforeEach(() => {
  const style = document.createElement("style");
  style.textContent = STYLES.map((file) => readFileSync(file, "utf8")).join("\n");
  document.head.append(style);
  document.body.dataset.ground = "ink";
});

afterEach(() => {
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  delete document.body.dataset.ground;
});

function colourOf(role: string, at: Element): string {
  const next = /^var\((--[\w-]+)\)$/.exec(getComputedStyle(at).getPropertyValue(role).trim())?.[1];
  return next === undefined ? hexOf(role) : colourOf(next, at);
}

const page = (line: ReactElement) => line;
const camera = (line: ReactElement) =>
  createElement("div", { "data-look": "light" }, createElement("div", { "data-chrome": "camera" }, line));
const copy = { line: "A new version is ready.", action: "Load it" };

it.each([
  { line: "no signal", part: createElement(NoSignal), role: "--ui-strong", colour: "--ink", over: "--white" },
  {
    line: "a full phone",
    part: createElement(StorageFull),
    role: "--status-error",
    colour: "--red-700",
    over: "--white",
  },
  {
    line: "a new version",
    part: createElement(UpdateReady, { copy, resting: false }),
    role: "--ui-raised",
    colour: "--white",
    over: "--white",
  },
])("draws $line in the light set", ({ part, role, colour, over }) => {
  for (const where of [page, camera]) {
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    flushSync(() => {
      root.render(where(part));
    });
    const drawn = document.querySelector("[role=status], [role=alert]");
    if (drawn === null) throw new Error("no line drawn");
    expect(colourOf(role, drawn)).toBe(hexOf(colour));
    expect(colourOf("--ui-on-strong", drawn)).toBe(hexOf(over));
    flushSync(() => {
      root.unmount();
    });
  }
});
