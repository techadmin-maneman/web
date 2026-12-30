// What is saved inside an open sheet and changes Home: the page beneath does not read Home until the sheet closes, or
// never where it is closed with nothing booked, so it is read there and then for the phone to keep.

import { act, createElement, type ContextType, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BookingSheet } from "../../apps/app/src/booking/BookingSheet.tsx";
import { ConfirmedStep } from "../../apps/app/src/booking/steps/OutcomeSteps.tsx";
import { booking } from "../../apps/app/src/content.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { holdOf } from "./app-holds.ts";

// The forms themselves are tested where they are used; here each is a press that has saved.
const form = vi.hoisted(() => ({
  of: async (label: string, saved: string) => {
    const { createElement: element } = await import("react");
    return (props: { onSaved: (kept: string) => void }) =>
      element(
        "button",
        {
          id: label,
          onClick: () => {
            props.onSaved(saved);
          },
        },
        label,
      );
  },
}));
vi.mock("../../apps/app/src/booking/steps/AddressStep.tsx", async () => {
  const Saves = await form.of("save-address", "");
  return { AddressStep: Saves, NotServedStep: Saves };
});
vi.mock("../../apps/app/src/booking/NoteSheet.tsx", async () => ({
  NoteSheet: await form.of("save-note", "The lift is out"),
}));

/** A client whose saved address we do not come to. */
const PROFILE = {
  ...{ name: "Rohit Malhotra", mobile: "+91 98xxx x4417", consents: [], care_person: null },
  care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
  address: {
    ...{ line1: "House 4417, Tower C", line2: null, locality: "Sector 65", city: "Gurgaon", pincode: "122018" },
    ...{ access_notes: null, building: null, flat: null, floor: null, tower: null, landmark: null, place_id: null },
  },
  ...{ address_given_to_ops: null, address_pinned: true, number_change: null, number_change_decided: null },
  ...{ deletion: null, deletion_rejected: null, grievances: [] },
};

let root: Root;
let homes: number;
const refresh = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  homes = 0;
  refresh.mockClear();
  const refused = (status: number, code: string) => Response.json({ error: { code, request_id: "r" } }, { status });
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url: string) => {
      const { pathname } = new URL(url, "https://app.maneman.test");
      if (pathname === "/api/me") homes += 1;
      if (pathname === "/api/profile") return Response.json(PROFILE);
      return pathname === "/api/availability" ? refused(422, "not_served") : refused(503, "unavailable");
    }),
  );
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function draw(screen: ReactElement): Promise<void> {
  const session = { me: {}, refresh } as unknown as ContextType<typeof SessionContext>;
  act(() => {
    root.render(createElement(SessionContext, { value: session }, screen));
  });
  await answered();
}
async function press(button: Element | null | undefined): Promise<void> {
  if (!(button instanceof HTMLElement)) throw new Error("nothing to press");
  act(() => {
    button.click();
  });
  await answered();
}

it("keeps Home anew once an address is saved in the booking sheet, which may be closed with nothing booked", async () => {
  await draw(createElement(BookingSheet, { type: "consultation", onClose: vi.fn() }));
  expect(homes).toBe(0);
  await press(document.querySelector("#save-address"));
  expect([homes, refresh.mock.calls.length]).toEqual([1, 0]);
});

it("keeps Home anew once a note is saved on the visit just booked, and draws it only after that screen", async () => {
  await draw(
    createElement(ConfirmedStep, {
      hold: holdOf({ visit_id: "11111111-1111-4111-8111-111111111111" }),
      address: null,
      onDone: vi.fn(),
    } as never),
  );
  const note = booking.confirmed.note(holdOf().technician?.name.split(" ")[0] ?? null);
  await press([...document.querySelectorAll("button")].find(({ textContent }) => textContent === note));
  await press(document.querySelector("#save-note"));
  expect([homes, refresh.mock.calls.length]).toEqual([1, 0]);
});
