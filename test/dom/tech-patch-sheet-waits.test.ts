// "Can't be serviced" beneath a Safety sheet (apps/tech/src/steps/CannotService.tsx): the sheet due to open by itself, as its
// photograph is kept or its close comes back refused, waits for that one to close.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { steps } from "../../apps/tech/src/content.ts";
import { sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

openDialogsAsJsdomCan();

const copy = steps.cannotService;
const JOB = {
  id: "22222222-2222-4222-8222-222222222222",
  badge: "prepaid",
  payment_link: null,
  progress: { outcome: null },
} as unknown as Job;
const REFUSED = {
  id: "close",
  job_id: JOB.id,
  kind: "outcome",
  state: "failed",
  note: null,
  fields: [],
} as unknown as Queued;

let shutter: () => Promise<void> = () => Promise.resolve();
const PICTURE = { photo: { blob: null }, small: { blob: null } };
vi.mock("../../apps/tech/src/camera/index.ts", () => ({
  OnePhoto: (props: { onTaken: (taken: typeof PICTURE) => Promise<void> }) => {
    shutter = () => props.onTaken(PICTURE);
    return "camera";
  },
}));
vi.mock("../../apps/tech/src/lib/useOutbox.ts", () => ({ useOutbox: () => ({ frames: [] }) }));
vi.mock("../../apps/tech/src/store/outbox.ts", async (original) => ({
  ...(await original<object>()),
  keepFrame: () => Promise.resolve(),
}));
const { CannotService } = await import("../../apps/tech/src/steps/CannotService.tsx");

let page: HTMLDivElement;
let root: Root;
const draw = (refused: Queued | null) => {
  act(() => {
    root.render(createElement(CannotService, { job: JOB, offered: true, refused, onClose: () => Promise.resolve() }));
  });
};
const sheet = () => [...document.querySelectorAll("dialog")].find((each) => each.textContent.includes(copy.photo));
const press = (words: string) => {
  act(() => [...document.querySelectorAll("button")].find((each) => each.textContent === words)?.click());
};
/** A Safety sheet drawn; what it gives closes it. */
const safetyOpens = () => {
  const closes: (() => void)[] = [];
  act(() => void closes.push(sheetDrawn()));
  return () => {
    act(() => closes[0]?.());
  };
};

beforeEach(() => {
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("opens again with its photograph only as the Safety sheet closes, the camera there till then", async () => {
  draw(null);
  press(copy.action);
  expect(sheet()).toBeDefined();
  // A press on the sheet counts once it could be read (@maneman/ui/useRead).
  await act(() => new Promise((read) => setTimeout(read, 700)));
  press(copy.take);
  expect(page.textContent).toContain("camera");
  const close = safetyOpens();
  await act(() => shutter());
  await answered();
  expect(sheet()).toBeUndefined();
  expect(page.textContent).toContain("camera");
  close();
  expect(sheet()).toBeDefined();
  expect(page.textContent).not.toContain("camera");
});

it("opens for a close that was refused only as the Safety sheet closes", () => {
  const close = safetyOpens();
  draw(REFUSED);
  expect(sheet()).toBeUndefined();
  close();
  expect(sheet()).toBeDefined();
});
