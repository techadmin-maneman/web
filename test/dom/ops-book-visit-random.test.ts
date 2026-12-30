// Book a visit (apps/ops/src/clients/BookVisit.tsx) in random orders of what a person may do and of what becomes of the
// client's address meanwhile: a kind or a time picked, the days moved on and back, Book pressed, an address saved in the
// drawer, one changed in another tab; half of them from a task that hands on a window. A booking is sent only for a time
// the person picked since the days were last theirs to pick from, or the first in the window handed on while they have
// picked none and changed neither the kind, the days nor a whole address; never the first free one in its place; and
// Book is ready while there is such a time. Nothing of a booking is drawn while the address stops it, and an address
// saved ends what was said of a time refused before it.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VisitAvailability, VisitToBook } from "../../apps/ops/src/api.ts";
import { BookVisit } from "../../apps/ops/src/clients/BookVisit.tsx";
import { copy } from "../../apps/ops/src/clients/book-slot.ts";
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
const PLACES = { none: [], far: [], paused: ["10:00", "14:00"], near: ["10:30", "14:00"], late: ["15:00"] };
type Place = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as Place[];

let place: Place;
let random: () => number;
/** The time the person picked, null once it is let go; and what broke the rule. */
let mine: string | null;
/** Whether the window a task handed on still stands: until a time is picked, or a booking in it is refused. */
let handed: boolean;
let wrong: string[];
let root: Root;
let page: HTMLElement;

const oneOf = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)];
/** Whether an address was saved since Book was last pressed. */
let saved: boolean;
const saves = (onSaved: (address: object) => void) => {
  saved = true;
  place = oneOf(NAMES.slice(1)) ?? "near";
  onSaved({ pincode: "122018" });
};
const FIRST_DAY = "2027-09-23";
/** The first day of the fortnight drawn. */
let first: string;
const startsAt = (time: string) => `${first}T${time}:00.000Z`;

function refusalOf(kind: string): VisitAvailability["address_refusal"] {
  if (place === "none") return "address_required";
  return place === "far" || (place === "paused" && kind === "consultation") ? "not_served" : null;
}

function offered(kind: VisitAvailability["kind"], from: string | undefined): VisitAvailability {
  first = from ?? FIRST_DAY;
  const refusal = refusalOf(kind);
  const service = { tier: "standard", name: "Visit", minutes: 60 };
  const technicians = [{ id: "t1", name: "Imran Qureshi" }];
  const starts = PLACES[place].map((time) => ({
    ...{ time, starts_at: startsAt(time) },
    technicians: technicians.map((each) => ({ ...each, added_drive_minutes: 0 })),
  }));
  const windows = [
    { window: "morning" as const, start: "09:00", end: "13:00", technicians },
    { window: "afternoon" as const, start: "13:00", end: "17:00", technicians },
  ];
  return {
    ...{ kind, needs_profile: false, service, recommended: null, pays: "nothing", advance: null, credits: 0 },
    ...{ services: [{ ...service, price: { amount_ex_gst: 0, amount: 0, gst_percent: 0 } }], add_ons: [], owed: [] },
    address: null,
    address_pincode: place === "none" ? null : "122018",
    address_refusal: refusal,
    days: refusal === null ? [{ date: first, windows, starts }] : [],
  };
}

const refused = (code: string) => ({ ok: false as const, status: 409, code, fields: [], moved: null, requestId: null });
const all = (query: string) => [...document.querySelectorAll<HTMLElement>(query)];
const waits = (each: HTMLButtonElement | undefined) =>
  each?.disabled === true || each?.getAttribute("aria-disabled") === "true";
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
  vi.spyOn(clientsApi, "visitAvailability").mockImplementation(({ kind, from }) =>
    Promise.resolve({ ok: true, body: offered(kind, from) } as never),
  );
  vi.spyOn(clientsApi, "bookVisit").mockImplementation((visit: VisitToBook) => {
    const theirs = ready();
    if (visit.starts_at !== theirs) wrong.push(`sent ${String(visit.starts_at)}, picked ${String(theirs)}`);
    [mine, handed, saved] = [null, false, false];
    const code = refusalOf(visit.kind) ?? "taken";
    // The address may go as the time is refused, so the days read again find it gone.
    if (random() < 0.3) place = "none";
    return Promise.resolve(refused(code) as never);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const STEPS_OF: Record<string, () => void> = {
  kind: () => {
    const kind = oneOf(all('input[name="book-kind"]:not(:checked)'));
    if (kind === undefined) return;
    [mine, handed] = [null, false];
    kind.click();
  },
  time: () => {
    const at = Math.floor(random() * all('input[name="book-time"]').length);
    const time = all('input[name="book-time"]')[at];
    // One already ticked, as the first in a window handed on is, is no pick when pressed again.
    if (time?.closest("[inert]") !== null || time.matches(":checked")) return;
    [mine, handed] = [startsAt(drawn[at] ?? ""), false];
    time.click();
  },
  days: () => {
    const move = oneOf(all("button:not(:disabled)").filter((each) => /^(Earlier|Later) days$/.test(each.textContent)));
    if (move === undefined) return;
    handed = false;
    move.click();
  },
  book: () => {
    if (submit()?.disabled === false) submit()?.click();
  },
  save: () => {
    // The kinds are drawn beside an address that is whole and not served, and not where there is none.
    if (all("#save").length > 0 && all('input[name="book-kind"]').length > 0) handed = false;
    (all("#save")[0] ?? oneOf(all('button[aria-label="Replace address"]')))?.click();
  },
  elsewhere: () => {
    place = oneOf(NAMES) ?? "near";
  },
};
const stillSaidTaken = () => saved && document.body.textContent.includes(copy.errors.taken);
/** The time Book may send: the first in the window handed on, else the one picked while it is drawn; null for none. */
function ready(): string | null {
  const [earliest = "23:59"] = drawn;
  if (handed) return earliest < "13:00" ? startsAt(earliest) : null;
  return drawn.some((time) => startsAt(time) === mine) ? mine : null;
}

/** The times drawn, as the last read gave them. */
let drawn: readonly string[] = [];

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))("books only a time picked, seed %i", async (seed) => {
  random = numbers(seed);
  [place, mine, wrong] = [oneOf(NAMES) ?? "near", null, []];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  [handed, saved] = [seed % 2 === 0, false];
  const prefill = { choice: "service" as const, ...(handed && { window: "morning" as const }) };
  const whose = { clientId: "c1", name: "Rohit Malhotra", prefill };
  await act(async () => {
    root.render(createElement(BookVisit, { ...whose, onClose: () => undefined }));
    await Promise.resolve();
  });
  for (let step = 0; step < STEPS; step += 1) {
    drawn = all('input[name="book-time"]').map((each) => {
      const [, hour, minute = "", half] = /(\d+):(\d+) (am|pm)/.exec(each.closest("label")?.textContent ?? "") ?? [];
      return `${String((Number(hour) % 12) + (half === "pm" ? 12 : 0)).padStart(2, "0")}:${minute}`;
    });
    const isReady = submit() !== undefined && !waits(submit());
    if (submit() !== undefined && isReady !== (ready() !== null)) {
      wrong.push(`Book ${isReady ? "is ready" : "waits"}, the time theirs being ${String(ready())}`);
    }
    await act(async () => {
      STEPS_OF[oneOf(Object.keys(STEPS_OF)) ?? "time"]?.();
      await vi.dynamicImportSettled();
    });
    if (stillSaidTaken()) {
      wrong.push("a time is still said to be taken, of an address since replaced");
    }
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
