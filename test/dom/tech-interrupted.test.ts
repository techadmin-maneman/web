// A job called off under the phone (apps/tech/src/frame/Interrupted.tsx) and the Safety sheet, on one screen: nothing
// stands over an SOS, so what was called off is said before the sheet opens and again once it closes, never over it.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { interrupted, safety } from "../../apps/tech/src/content.ts";
import { Interrupted } from "../../apps/tech/src/frame/Interrupted.tsx";
import { UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { closeSafety, openSafety, signedOutSos } from "../../apps/tech/src/lib/sos.ts";
import { OutboxContext } from "../../apps/tech/src/lib/useOutbox.ts";
import type { Queued } from "../../apps/tech/src/store/outbox.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

vi.mock("../../apps/tech/src/lib/useDay.ts", async (original) => ({
  ...(await original<object>()),
  useHeldJobs: () => new Map([["job-1", { client: "Rohit M." }]]),
}));

const TECHNICIAN = "7e000000-0000-4000-8000-000000000001";
const CALLED_OFF = {
  seq: 1,
  job_id: "job-1",
  kind: "checklist",
  state: "superseded",
  fields: ["status"],
  moved: null,
  note: null,
  starts_at: "2026-11-12T10:30:00.000Z",
} as unknown as Queued;

let page: HTMLDivElement;
let root: Root;

const draw = (events: readonly Queued[]) => {
  const waiting = { events, frames: [], read: true, lost: false, landed: 0 };
  act(() => {
    root.render(
      createElement(
        OutboxContext,
        { value: waiting },
        createElement(Fragment, null, createElement(UnsentSos, { technician: TECHNICIAN }), createElement(Interrupted)),
      ),
    );
  });
};
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const open = () => [...document.querySelectorAll("dialog[open]")].map((sheet) => sheet.textContent);
const saysCalledOff = () => open().some((words) => words.includes(interrupted.cancelledOf("Rohit M.")));
const isSafetyOpen = () => document.querySelector(`dialog[open] button[aria-label="${safety.close}"]`) !== null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.useFakeTimers({ now: Date.parse("2026-11-12T10:42:00.000Z") });
  openDialogsAsJsdomCan();
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", () => Promise.resolve(notTheApi())),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    signedOutSos();
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("waits while the Safety sheet is open, and is said once it closes", async () => {
  draw([]);
  act(() => {
    openSafety("job-1");
  });
  await pass(700);
  draw([CALLED_OFF]);
  await pass(700);
  expect(isSafetyOpen()).toBe(true);
  expect(saysCalledOff()).toBe(false);

  act(() => {
    closeSafety();
  });
  await pass(700);
  expect(isSafetyOpen()).toBe(false);
  expect(saysCalledOff()).toBe(true);
});

it("gives way to a Safety sheet that opens, and comes back after it", async () => {
  draw([CALLED_OFF]);
  await pass(700);
  expect(saysCalledOff()).toBe(true);

  act(() => {
    openSafety("job-1");
  });
  await pass(700);
  expect(isSafetyOpen()).toBe(true);
  expect(saysCalledOff()).toBe(false);

  act(() => {
    closeSafety();
  });
  await pass(700);
  expect(saysCalledOff()).toBe(true);
});
