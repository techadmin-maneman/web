// What Book a visit (apps/ops/src/clients/BookVisit.tsx) says while a client's address stops the visit: the pincode
// line through a change of kind, what is read out, whether a name is asked, and why a press of Book came to the form;
// and the one time Book stands ready for unpicked: the first in the window, on the day, a task asked for.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VisitAvailability } from "../../apps/ops/src/api.ts";
import { copy } from "../../apps/ops/src/clients/book-slot.ts";
import { type Prefill, TITLE_ID } from "../../apps/ops/src/clients/BookingBody.tsx";
import { BookVisit } from "../../apps/ops/src/clients/BookVisit.tsx";
import { clientsApi } from "../../apps/ops/src/clients/clients-api.ts";
import { clients } from "../../apps/ops/src/content.ts";
import { givenAddress } from "../../apps/ops/src/content/given-address.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

vi.mock("../../apps/ops/src/lib/access.ts", async (original) => ({
  ...(await original<object>()),
  useAccess: () => ({ mayCall: () => maySave, reaches: () => true }),
}));

let maySave = true;

const PINCODE = "400050";
const FREE = { amount_ex_gst: 0, amount: 0, gst_percent: 0 };
const THURSDAY = "2027-09-23";
const FRIDAY = "2027-09-24";
const FAR = givenAddress.notServed(PINCODE);
const THEIRS = {
  ...{ line1: "Rose Villa", line2: null, building: "Rose Villa", flat: "12", floor: null, tower: null, landmark: null },
  ...{ locality: "Bandra West", city: "Mumbai", pincode: PINCODE, access_notes: null },
} as NonNullable<VisitAvailability["address"]>;
type Refusal = VisitAvailability["address_refusal"];

/** What the address stops of each kind, for a test to change; and the reads held back until let through. */
let refusalOf: (kind: string) => Refusal;
let held: (() => void)[] | null;
/** The times free of each day, for a kind. */
let freeOn: (kind: string) => Record<string, readonly string[]>;
/** Their address as the drawer is given it: null too where it is withheld, though its pincode is not. */
let theirs: VisitAvailability["address"];
let pincodeOf: (refusal: Refusal) => string | null;
let root: Root;

function offered(kind: VisitAvailability["kind"]): VisitAvailability {
  const refusal = refusalOf(kind);
  const service = { tier: "standard", name: "Visit", minutes: 60 };
  const technicians = [{ id: "t1", name: "Imran Qureshi" }];
  const windows = [
    { window: "morning", start: "09:00", end: "13:00", technicians },
    { window: "afternoon", start: "13:00", end: "17:00", technicians },
  ];
  const by = technicians.map((each) => ({ ...each, added_drive_minutes: 0 }));
  const days = Object.entries(freeOn(kind)).map(([date, times]) => ({
    ...{ date, windows },
    starts: times.map((time) => ({ time, starts_at: `${date}T${time}:00.000Z`, technicians: by })),
  }));
  return {
    ...{ kind, needs_profile: false, service, recommended: null, pays: "nothing", advance: null, credits: 0 },
    ...{
      services: ["standard", "premium"].map((tier) => ({ ...service, tier, name: tier, price: FREE })),
      add_ons: [],
      owed: [],
    },
    ...{ address: theirs, address_pincode: pincodeOf(refusal), address_refusal: refusal },
    days: refusal === null ? days : [],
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

async function open(name = "Rohit Malhotra", more: Partial<Prefill> = {}) {
  const prefill = { choice: "service" as const, window: "morning" as const, ...more };
  await act(async () => {
    root.render(createElement(BookVisit, { clientId: "c1", name, mobile: "+919810000001", prefill, onClose: vi.fn() }));
    await vi.dynamicImportSettled();
  });
}

beforeEach(() => {
  hearSaid();
  held = null;
  maySave = true;
  theirs = THEIRS;
  pincodeOf = (refusal) => (refusal === "address_required" ? null : PINCODE);
  freeOn = () => ({ [THURSDAY]: ["10:00"] });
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
  forgetSaid();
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

it.each([
  { who: "someone who may save one", may: true, forms: 1 },
  { who: "someone who may not", may: false, forms: 0 },
])("says to $who why Book was refused, where the address went meanwhile", async ({ may, forms }) => {
  maySave = may;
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
  expect(document.body.textContent.split(clients.visits.noAddress)).toHaveLength(2);
  expect(all("form")).toHaveLength(forms);
});

/** The address form filled, but for the pincode another, and saved. */
async function giveAddress() {
  vi.spyOn(clientsApi, "saveGivenAddress").mockResolvedValue({ ok: true, body: THEIRS } as never);
  act(() => {
    for (const box of all("form input") as HTMLInputElement[]) {
      if (box.type === "radio") continue;
      const value = box.inputMode === "numeric" ? PINCODE : "Rose Villa";
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await act(async () => {
    all('button[type="submit"]')
      .find((each) => each.textContent === givenAddress.save)
      ?.click();
    await vi.dynamicImportSettled();
  });
}

it("reads out a pincode we do not come to, where the address just given is at one", async () => {
  refusalOf = () => "address_required";
  theirs = null;
  await open();
  refusalOf = () => "not_served";
  theirs = THEIRS;
  await giveAddress();
  expect(all('[role="alert"]').map((each) => each.textContent)).toEqual([FAR]);
  expect(said()).toEqual([]);
});

it("finds the times in the pincode line's own place, and gives the keyboard to the title, once replaced", async () => {
  refusalOf = () => "not_served";
  await open();
  const place = () => all('[role="status"] > div > p')[0]?.className;
  const line = place();
  replace()?.focus();
  act(() => replace()?.click());
  held = [];
  refusalOf = () => null;
  await giveAddress();
  expect(said()).toEqual([copy.loading]);
  expect(line).toBeTruthy();
  expect(place()).toBe(line);
  await vi.waitFor(() => {
    expect(document.activeElement?.id).toBe(TITLE_ID);
  });
});

it.each(["address_required", "not_served"] as const)(
  "offers no form over an address there and withheld: %s",
  async (refusal) => {
    refusalOf = () => refusal;
    theirs = null;
    pincodeOf = () => PINCODE;
    await open();
    expect(document.body.textContent).toContain(refusal === "not_served" ? FAR : givenAddress.incomplete);
    expect(replace()).toBeUndefined();
    expect(all("input").filter((each) => (each as HTMLInputElement).type !== "radio")).toEqual([]);
  },
);

it.each([
  { how: "saved", answer: { ok: true, body: { pincode: "110001" } }, words: givenAddress.saved },
  { how: "never answered", answer: { ok: false, status: 0, code: "unconfirmed", fields: [] }, words: UNCONFIRMED },
])("says what became of an address given in the drawer, $how", async ({ how, answer, words }) => {
  refusalOf = () => "address_required";
  await open();
  vi.spyOn(clientsApi, "saveGivenAddress").mockResolvedValue(answer as never);
  act(() => {
    for (const box of all("form input") as HTMLInputElement[]) {
      const value = box.inputMode === "numeric" ? "110001" : "Rose Villa";
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await act(async () => {
    all('button[type="submit"]')[0]?.click();
    await vi.dynamicImportSettled();
  });
  expect(clientsApi.saveGivenAddress).toHaveBeenCalledTimes(1);
  if (how === "saved") expect(saidNow()?.words).toBe(words);
  else expect(document.body.textContent).toContain(words);
});

it("says nothing over the form where none has been pressed", async () => {
  refusalOf = () => "address_required";
  await open();
  expect(all("form")).toHaveLength(1);
  expect(all('[role="alert"]')).toEqual([]);
});

it("is a step of the drawer it opens from, with Back to what was there", async () => {
  refusalOf = () => null;
  const onClose = vi.fn();
  const prefill = { choice: "service" as const };
  const booking = createElement(BookVisit, { clientId: "c1", name: "Rohit Malhotra", prefill, step: true, onClose });
  const holds = { title: "A call", onClose: vi.fn(), children: booking };
  await act(async () => {
    root.render(createElement(Drawer, holds));
    await vi.dynamicImportSettled();
  });
  expect(all("dialog")).toHaveLength(1);
  expect(document.activeElement?.id).toBe(TITLE_ID);
  expect(document.activeElement?.textContent).toBe(copy.title("Rohit Malhotra"));
  act(() => all(`button[aria-label="${DISMISS.back}"]`).at(-1)?.click());
  expect(onClose).toHaveBeenCalledExactlyOnceWith(null);
  expect(holds.onClose).not.toHaveBeenCalled();
});

const book = () => all('button[type="submit"]').map((each) => [each.textContent, (each as HTMLButtonElement).disabled]);
const WAITS = [[copy.chooseTime, true]];

it("stands ready for the first start in the window and on the day a task asked for", async () => {
  refusalOf = () => null;
  freeOn = () => ({ [THURSDAY]: ["10:00"], [FRIDAY]: ["09:00", "10:00"] });
  await open(undefined, { date: FRIDAY });
  expect(book()).toEqual([[expect.stringMatching(/^Book Fri\s24\sSep/), false]]);
});

it("waits for a time where the day a task asked for is full, though that window is free on another", async () => {
  refusalOf = () => null;
  freeOn = () => ({ [THURSDAY]: ["10:00"], [FRIDAY]: [] });
  await open(undefined, { date: FRIDAY });
  expect(book()).toEqual(WAITS);
});

it("waits for a time where nothing is free in the window a task asked for, though the day has others", async () => {
  refusalOf = () => null;
  freeOn = () => ({ [THURSDAY]: ["15:00"] });
  await open();
  expect(book()).toEqual(WAITS);
});

it("keeps a time picked on the day drawn first, where an earlier day comes free", async () => {
  refusalOf = () => null;
  freeOn = () => ({ [THURSDAY]: [], [FRIDAY]: ["10:00", "15:00"] });
  await open();
  await act(async () => {
    all('input[name="book-time"]')[1]?.click();
    await Promise.resolve();
  });
  const picked = book();
  expect(picked).toEqual([[expect.stringMatching(/^Book Fri\s24\sSep/), false]]);
  freeOn = () => ({ [THURSDAY]: ["10:00"], [FRIDAY]: ["10:00", "15:00"] });
  // Another tab frees Thursday; the service chosen again reads the days afresh.
  await act(async () => {
    const tier = all("select").find((each) => each.querySelector('option[value="premium"]') !== null);
    (tier as HTMLSelectElement).value = "premium";
    tier?.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.dynamicImportSettled();
  });
  expect(book()).toEqual(picked);
});
