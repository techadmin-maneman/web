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

const held = vi.hoisted(() => new Map([["job-1", { client: "Rohit M." }]]));
vi.mock("../../apps/tech/src/lib/useDay.ts", async (original) => ({
  ...(await original<object>()),
  useHeldJobs: () => held,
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

// Seeded orders of two visits called off, the shield, its cross and Back to Today. A failure names its seed.
it("in any order, says each visit called off once, alone, and never while the Safety sheet is open", async () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    let state = seed;
    const next = (count: number) => {
      state = (state * 48271) % 2147483647;
      return state % count;
    };
    const visits = ["Rohit M.", "Vikram S."].map((client, at) => ({
      client,
      id: `seed-${String(seed)}-${String(at)}`,
    }));
    for (const { client, id } of visits) held.set(id, { client });
    let calledOff: readonly Queued[] = [];
    const answered = new Set<string>();
    const shield = { isOpen: false };
    const due = () => calledOff.find(({ job_id }) => !answered.has(job_id));
    const callOff = (at: number) => () => {
      const id = visits[at]?.id ?? "";
      if (calledOff.some(({ job_id }) => job_id === id)) return;
      calledOff = [...calledOff, { ...CALLED_OFF, seq: calledOff.length + 1, job_id: id }];
      draw(calledOff);
    };
    const steps: Readonly<Record<string, () => void>> = {
      "first called off": callOff(0),
      "second called off": callOff(1),
      shield: () => {
        shield.isOpen = true;
        act(() => {
          openSafety(visits[0]?.id ?? "");
        });
      },
      cross: () => {
        shield.isOpen = false;
        act(() => {
          closeSafety();
        });
      },
      "Back to Today": () => {
        const button = [...document.querySelectorAll<HTMLButtonElement>("dialog[open] button")].find(
          ({ textContent }) => textContent === interrupted.today,
        );
        if (button === undefined) return;
        const said = due();
        if (said !== undefined) answered.add(said.job_id);
        act(() => {
          button.click();
        });
      },
    };
    draw([]);
    const walked: string[] = [];
    for (const name of [
      ...Array.from({ length: 12 }, () => Object.keys(steps)[next(Object.keys(steps).length)] ?? "cross"),
      ...["cross", "Back to Today", "Back to Today"],
    ]) {
      walked.push(name);
      steps[name]?.();
      await pass(700);
      const at = `seed ${String(seed)}: ${walked.join(", ")}`;
      expect(isSafetyOpen(), at).toBe(shield.isOpen);
      const one = shield.isOpen ? undefined : due();
      const says = visits.filter(({ client }) =>
        open().some((words) => words.includes(interrupted.cancelledOf(client))),
      );
      expect(
        says.map(({ id }) => id),
        at,
      ).toEqual(one === undefined ? [] : [one.job_id]);
      expect(open().length, at).toBeLessThanOrEqual(1);
    }
    expect(due(), `seed ${String(seed)}`).toBeUndefined();
  }
}, 60_000);
