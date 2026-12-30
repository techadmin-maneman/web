// What Book a visit (apps/ops/src/clients/BookVisit.tsx) says while a client's address stops the visit: the pincode
// line through a change of kind, what is read out, whether a name is asked, and why a press of Book came to the form.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VisitAvailability } from "../../apps/ops/src/api.ts";
import { copy } from "../../apps/ops/src/clients/book-slot.ts";
import { BookVisit } from "../../apps/ops/src/clients/BookVisit.tsx";
import { clientsApi } from "../../apps/ops/src/clients/clients-api.ts";
import { clients } from "../../apps/ops/src/content.ts";
import { givenAddress } from "../../apps/ops/src/content/given-address.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

vi.mock("../../apps/ops/src/lib/access.ts", async (original) => ({
  ...(await original<object>()),
  useAccess: () => ({ mayCall: () => true, reaches: () => true }),
}));

const PINCODE = "400050";
const FAR = givenAddress.notServed(PINCODE);
type Refusal = VisitAvailability["address_refusal"];

/** What the address stops of each kind, for a test to change; and the reads held back until let through. */
let refusalOf: (kind: string) => Refusal;
let held: (() => void)[] | null;
let root: Root;

function offered(kind: VisitAvailability["kind"]): VisitAvailability {
  const refusal = refusalOf(kind);
  const service = { tier: "standard", name: "Visit", minutes: 60 };
  const technicians = [{ id: "t1", name: "Imran Qureshi" }];
  const starts = [
    {
      time: "10:00",
      starts_at: "2027-09-23T04:30:00.000Z",
      technicians: [{ ...technicians[0], added_drive_minutes: 0 }],
    },
  ];
  const windows = [{ window: "morning", start: "09:00", end: "13:00", technicians }];
  return {
    ...{ kind, needs_profile: false, service, recommended: null, pays: "nothing", advance: null, credits: 0 },
    ...{ services: [{ ...service, price: { amount_ex_gst: 0, amount: 0, gst_percent: 0 } }], add_ons: [], owed: [] },
    ...{ address: null, address_pincode: refusal === "address_required" ? null : PINCODE, address_refusal: refusal },
    days: refusal === null ? [{ date: "2027-09-23", windows, starts }] : [],
  } as VisitAvailability;
}

const all = (query: string) => [...document.querySelectorAll<HTMLElement>(query)];
const said = () => all('[role="status"]').map((each) => each.textContent);
const replace = () => all(`button[aria-label="${givenAddress.change}"]`)[0];

/** A kind chosen by its name, and what follows at once. */
const choose = (name: string) =>
  act(async () => {
    all('input[name="book-kind"]')
      .find((each) => each.closest("label")?.textContent === name)
      ?.click();
    await Promise.resolve();
  });

async function open(name = "Rohit Malhotra") {
  const prefill = { choice: "service" as const, window: "morning" as const };
  await act(async () => {
    root.render(createElement(BookVisit, { clientId: "c1", name, mobile: "+919810000001", prefill, onClose: vi.fn() }));
    await vi.dynamicImportSettled();
  });
}

beforeEach(() => {
  held = null;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  vi.spyOn(clientsApi, "visitAvailability").mockImplementation(({ kind }) => {
    const answer = { ok: true, body: offered(kind) } as never;
    if (held === null) return Promise.resolve(answer);
    return new Promise((resolve) =>
      held?.push(() => {
        resolve(answer);
      }),
    );
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("keeps the pincode line through a change of kind, until the read is seen to take a while", async () => {
  refusalOf = () => "not_served";
  await open();
  expect(said()).toEqual([FAR]);

  vi.useFakeTimers();
  held = [];
  await choose(copy.kinds.replacement);
  expect(said()).toEqual([FAR]);
  // Kept where it was, and not to be pressed for an address that may stop nothing now.
  expect(replace()?.closest("[inert]")).not.toBeNull();
  act(() => {
    vi.advanceTimersByTime(400);
  });
  expect(said()).toEqual([copy.loading]);
  expect(replace()).toBeUndefined();
});

it("turns one status line to the pincode where another kind is stopped, so it is read out", async () => {
  refusalOf = (kind) => (kind === "consultation" ? "not_served" : null);
  await open();
  const [line] = all('[role="status"]');
  expect(said()).toEqual([""]);
  await choose(copy.kinds.consultation);
  expect(said()).toEqual([FAR]);
  expect(all('[role="status"]')[0]).toBe(line);
});

it("asks for a name with the days, and not where the address stops the visit", async () => {
  refusalOf = (kind) => (kind === "consultation" ? "not_served" : null);
  await open("");
  const names = () => all('input[type="text"], input:not([type])').length;
  expect(names()).toBe(1);
  await choose(copy.kinds.consultation);
  expect(names()).toBe(0);
});

it("says over the form why Book was refused, where the address went meanwhile", async () => {
  refusalOf = () => null;
  await open();
  vi.spyOn(clientsApi, "bookVisit").mockImplementation(() => {
    refusalOf = () => "address_required";
    const refused = { ok: false, status: 409, code: "address_required", fields: [], moved: null, requestId: null };
    return Promise.resolve(refused as never);
  });
  await act(async () => {
    all('button[type="submit"]')[0]?.click();
    await vi.dynamicImportSettled();
  });
  expect(all('[role="alert"]').map((each) => each.textContent)).toEqual([clients.visits.noAddress]);
  expect(all("form")).toHaveLength(1);
});

it("says nothing over the form where none has been pressed", async () => {
  refusalOf = () => "address_required";
  await open();
  expect(all("form")).toHaveLength(1);
  expect(all('[role="alert"]')).toEqual([]);
});
