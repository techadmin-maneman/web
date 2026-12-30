// A client whose number is somebody else's, on the dispatch board (apps/ops/src/dispatch/BlockDrawer.tsx and
// TrayDrawer.tsx): neither drawer offers to call or message it, and a move they have not heard of says why. Every name is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { dispatch } from "../../apps/ops/src/content.ts";
import { BlockDrawer } from "../../apps/ops/src/dispatch/BlockDrawer.tsx";
import { TrayDrawer } from "../../apps/ops/src/dispatch/TrayDrawer.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const AT = "2026-09-23T03:30:00.000Z";
const visit = (isWrong: boolean) => ({
  ...{ appointment_id: "a1", type: "service", one_visit: false, service: null, client: "Rohit M.", sector: "Sec 65" },
  ...{ pincode: "122018", badge: "prepaid", slots: 1, minutes: 90, client_note: null, starts_at: AT, begun: null },
  ...{ window: "morning", window_hours: { start: "09:00", end: "12:00" }, status: "scheduled", notice_hours: 24 },
  ...{ proposal: null, draft: false, on_a_call: { booked: null, moved: null }, drive_minutes: null },
  ...{ date: "2026-09-23", offered_window: "morning", was_technician: null, asked_window: null },
  untold: { move_id: "m1", starts_at: AT, reason: "no_consent" },
  person: {
    ...{ id: "p1", name: "Rohit Malhotra", mobile: "+919810000001", whatsapp_visits: false, referred_by: null },
    ...{ said_no: false, number_wrong: isWrong },
  },
});
const nothing = { onMove: null, onMoveAnyway: null, onTold: null, onWithdraw: null, change: null, onLetIn: null };
const DRAWERS = {
  "the visit's": (isWrong: boolean) => {
    const technician = { technician_id: "t1", name: "Imran Qureshi", days: [] };
    const job = { kind: "block", block: visit(isWrong), technician, date: "2026-09-23" };
    const props = { ...nothing, job, onChange: vi.fn(), onClose: vi.fn() };
    return createElement(BlockDrawer, props as unknown as Parameters<typeof BlockDrawer>[0]);
  },
  "the tray's": (isWrong: boolean) => {
    const props = { each: visit(isWrong), onAssign: null, onAssignTo: null, technicians: [], onClose: vi.fn() };
    return createElement(TrayDrawer, props as unknown as Parameters<typeof TrayDrawer>[0]);
  },
};

async function drawn(element: ReactElement): Promise<void> {
  openDialogsAsJsdomCan();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () =>
      Response.json({ error: { code: "internal_error", request_id: "r", fields: [] } }, { status: 500 }),
    ),
  );
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
    page.remove();
    vi.unstubAllGlobals();
  });
  act(() => {
    root.render(element);
  });
  await answered();
}

const CASES = Object.entries(DRAWERS).flatMap(([which, of]) =>
  [false, true].map((isWrong) => ({ which, of, isWrong })),
);

it.each(CASES)("$which drawer, a wrong number $isWrong: ways to reach them only where it is theirs", async (each) => {
  await drawn(each.of(each.isWrong));
  const ways = document.querySelectorAll('a[href^="tel:"], a[href*="wa.me"]');
  expect(ways.length > 0).toBe(!each.isWrong);
  const says = document.body.textContent.includes(dispatch.move.numberWrong);
  expect(says).toBe(each.isWrong && each.which === "the visit's");
});
