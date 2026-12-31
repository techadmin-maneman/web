// A visit's step refused as the visit had changed (apps/ops/src/dispatch/OpenedDrawer.tsx): the board and the visit's
// story are read again behind it, Back shows the visit as it now is, and closes the drawer of one no longer there. Every
// name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Board } from "../../apps/ops/src/api.ts";
import { dispatch } from "../../apps/ops/src/content.ts";
import { DispatchScreen } from "../../apps/ops/src/dispatch/DispatchScreen.tsx";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { BOARD } from "../../e2e/ops/fixtures/dispatch.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const VISIT = BOARD.technicians[0]?.days[0]?.blocks[0];
if (VISIT === undefined) throw new Error("the fixture has no visit");
const ID = VISIT.appointment_id;
const SECTOR = "Sector 82";

/** The board with Rohit's visit as given, or without it. */
const boardWith = (change: Partial<typeof VISIT> | null): Board => ({
  ...BOARD,
  technicians: BOARD.technicians.map((technician) => ({
    ...technician,
    days: technician.days.map((day) => ({
      ...day,
      blocks: day.blocks.flatMap((block) => {
        if (block.appointment_id !== ID) return [block];
        return change === null ? [] : [{ ...block, ...change }];
      }),
    })),
  })),
});

const WHOAMI = {
  ...{ signed_in_as: "ops@localhost", sign_out: null, cities: ["Gurgaon"], every_city: true },
  staff: { enforced: false, listed: false, roles: [], may_call: Object.keys(ROUTE_NEEDS) },
};

let page: HTMLElement;
let root: Root;
let board: Board;
let stories: number;

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(VISIT.starts_at) - 30 * 60_000 });
  openDialogsAsJsdomCan();
  forgetKept();
  [board, stories] = [BOARD, 0];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (pathname === "/api/dispatch") return Promise.resolve(Response.json(board));
      if (pathname === "/api/whoami") return Promise.resolve(Response.json(WHOAMI));
      if (pathname.endsWith("/story")) stories += 1;
      if (pathname.endsWith("/let-in")) {
        return Promise.resolve(Response.json({ error: { code: "not_changeable", request_id: "r" } }, { status: 409 }));
      }
      return Promise.resolve(notTheApi());
    }),
  );
  window.history.replaceState(null, "", `/dispatch?visit=${ID}`);
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  const none = () => undefined;
  const head = { setSub: none, setOver: none, setHeading: none, setRecord: none, setRecordHead: none, aside: null };
  act(() => {
    root.render(createElement(PageHead, { value: { ...head, actions: null } }, createElement(DispatchScreen)));
  });
  await act(answered);
  await act(answered);
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const shown = () => document.querySelector<HTMLElement>("[data-drawer-part]:not([hidden])");
async function press(words: string) {
  const found = [...(shown()?.querySelectorAll("button") ?? [])].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === words,
  );
  if (found === undefined) throw new Error(`no button "${words}" in: ${shown()?.textContent ?? "nothing"}`);
  await act(async () => {
    found.click();
    await answered();
  });
  await act(answered);
}

/** The check-in step filled and refused, the board by then as given. */
async function refused(now: Board) {
  await press(dispatch.drawer.letIn);
  const box = shown()?.querySelector("textarea");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "The pin is at the gate");
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  board = now;
  await press(dispatch.letIn.confirm);
  expect(shown()?.textContent).toContain(dispatch.letIn.errors.not_changeable);
}

it("shows the visit as read again on Back, its story read again too", async () => {
  const before = stories;
  await refused(boardWith({ sector: SECTOR }));
  expect(stories).toBeGreaterThan(before);
  await press(DISMISS.back);
  expect(shown()?.textContent).toContain(dispatch.drawer.area(SECTOR, VISIT.pincode));
});

it("closes the drawer on Back where the visit is no longer on the board", async () => {
  await refused(boardWith(null));
  await press(DISMISS.back);
  await historySettled();
  expect(document.querySelector("dialog[open]")).toBeNull();
});
