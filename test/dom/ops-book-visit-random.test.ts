// Book a visit (apps/ops/src/clients/BookVisit.tsx) in random orders of what a person may do and of what becomes of the
// client's address meanwhile: a kind or a time picked, Book pressed, an address saved in the drawer, one changed in
// another tab. Whatever the order, a booking is sent only for a time the person picked since the days were last theirs
// to pick from, never the first free one in its place; and nothing of a booking is drawn while the address stops it.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VisitAvailability, VisitToBook } from "../../apps/ops/src/api.ts";
import { BookVisit } from "../../apps/ops/src/clients/BookVisit.tsx";
import { clientsApi } from "../../apps/ops/src/clients/clients-api.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

vi.mock("../../apps/ops/src/lib/access.ts", async (original) => ({
  ...(await original<object>()),
  useAccess: () => ({ mayCall: () => true, reaches: () => true }),
}));
/** The address form, as one press that saves what the test holds next. */
vi.mock("../../apps/ops/src/clients/GivenAddress.tsx", () => ({
  GivenAddressForm: ({ onSaved }: { onSaved: (address: object) => void }) =>
    createElement("button", {
      type: "button",
      id: "save",
      onClick: () => {
        saves(onSaved);
      },
    }),
}));

const SEEDS = 30;
const STEPS = 40;
/** Where the client may live, and the times free there: a paused pincode takes no demo. */
const PLACES = { none: [], far: [], paused: ["10:00", "11:00"], near: ["10:30", "11:00"], other: ["09:00", "12:00"] };
type Place = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as Place[];

let place: Place;
let random: () => number;
/** The time the person picked, null once it is let go; and what broke the rule. */
let mine: string | null;
let wrong: string[];
let root: Root;
let page: HTMLElement;

const oneOf = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)];
const saves = (onSaved: (address: object) => void) => {
  place = oneOf(NAMES.slice(1)) ?? "near";
  onSaved({ pincode: "122018" });
};
const startsAt = (time: string) => `2027-09-23T${time}:00.000Z`;

function refusalOf(kind: string): VisitAvailability["address_refusal"] {
  if (place === "none") return "address_required";
  return place === "far" || (place === "paused" && kind === "consultation") ? "not_served" : null;
}

function offered(kind: VisitAvailability["kind"]): VisitAvailability {
  const refusal = refusalOf(kind);
  const service = { tier: "standard", name: "Visit", minutes: 60 };
  const technicians = [{ id: "t1", name: "Imran Qureshi" }];
  const starts = PLACES[place].map((time) => ({
    ...{ time, starts_at: startsAt(time) },
    technicians: technicians.map((each) => ({ ...each, added_drive_minutes: 0 })),
  }));
  const windows = [{ window: "morning" as const, start: "09:00", end: "13:00", technicians }];
  return {
    ...{ kind, needs_profile: false, service, recommended: null, pays: "nothing", advance: null, credits: 0 },
    ...{ services: [{ ...service, price: { amount_ex_gst: 0, amount: 0, gst_percent: 0 } }], add_ons: [], owed: [] },
    address: null,
    address_refusal: refusal,
    days: refusal === null ? [{ date: "2027-09-23", windows, starts }] : [],
  };
}

const refused = (code: string) => ({ ok: false as const, status: 409, code, fields: [], moved: null, requestId: null });
const all = (query: string) => [...document.querySelectorAll<HTMLElement>(query)];
const submit = () => all('button[type="submit"]')[0] as HTMLButtonElement | undefined;

/** mulberry32: the same numbers for a seed each time. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

beforeEach(() => {
  vi.spyOn(clientsApi, "visitAvailability").mockImplementation(({ kind }) =>
    Promise.resolve({ ok: true, body: offered(kind) } as never),
  );
  vi.spyOn(clientsApi, "bookVisit").mockImplementation((visit: VisitToBook) => {
    if (visit.starts_at !== mine) wrong.push(`sent ${String(visit.starts_at)}, picked ${String(mine)}`);
    mine = null;
    return Promise.resolve(refused(refusalOf(visit.kind) ?? "taken") as never);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const STEPS_OF: Record<string, () => void> = {
  kind: () => {
    const kind = oneOf(all('input[name="book-kind"]:not(:checked)'));
    if (kind === undefined) return;
    mine = null;
    kind.click();
  },
  time: () => {
    const at = Math.floor(random() * all('input[name="book-time"]').length);
    const time = all('input[name="book-time"]')[at];
    if (time?.closest("[inert]") !== null) return;
    mine = startsAt(drawn[at] ?? "");
    time.click();
  },
  book: () => {
    if (submit()?.disabled === false) submit()?.click();
  },
  save: () => {
    (all("#save")[0] ?? oneOf(all('button[aria-label="Replace address"]')))?.click();
  },
  elsewhere: () => {
    place = oneOf(NAMES) ?? "near";
  },
};
/** The times drawn, as the last read gave them. */
let drawn: readonly string[] = [];

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))("books only a time picked, seed %i", async (seed) => {
  random = numbers(seed);
  [place, mine, wrong] = [oneOf(NAMES) ?? "near", null, []];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  const whose = { clientId: "c1", name: "Rohit Malhotra", prefill: { choice: "service" as const } };
  await act(async () => {
    root.render(createElement(BookVisit, { ...whose, onClose: () => undefined }));
    await Promise.resolve();
  });
  for (let step = 0; step < STEPS; step += 1) {
    drawn = all('input[name="book-time"]').map((each) => {
      const [, hour = "", minute = ""] = /(\d+):(\d+)/.exec(each.closest("label")?.textContent ?? "") ?? [];
      return `${hour.padStart(2, "0")}:${minute}`;
    });
    await act(async () => {
      STEPS_OF[oneOf(Object.keys(STEPS_OF)) ?? "time"]?.();
      await vi.dynamicImportSettled();
    });
    if (all('input[name="book-kind"]').length === 0 || all('input[name="book-day"]').length === 0) {
      mine = null;
      if (submit() !== undefined) wrong.push("Book is drawn while the address stops the visit");
    }
  }
  act(() => {
    root.unmount();
  });
  page.remove();
  expect(wrong).toEqual([]);
});
