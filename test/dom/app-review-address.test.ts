// The address changed from the review, in the whole booking sheet (apps/app/src/booking/BookingSheet.tsx) over a fake of
// the API: from the moment the address's sheet has gone until the times are read again, nothing on screen books, changes
// or goes back to the time held for the address before it, however long the API takes to let that time go. Every name,
// address and price is made up.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type Address, type Hold } from "../../apps/app/src/api.ts";
import { BookingSheet } from "../../apps/app/src/booking/BookingSheet.tsx";
import { useSheetData } from "../../apps/app/src/booking/useSheetData.ts";
import { booking, profile } from "../../apps/app/src/content.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { holdOf } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered, renderHook } from "./render-hook.ts";

const OLD: Address = {
  ...{ line1: "Palm Grove Society", line2: null, locality: "Sector 65", city: "Gurgaon", pincode: "122018" },
  ...{ access_notes: null, building: null, flat: "House 4417", floor: null, tower: null, landmark: null },
  place_id: null,
};
const price = { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 };
const PAID = holdOf();
const FREE = holdOf({ price: { ...price, amount_ex_gst: 0, amount: 0 }, total: 0 });
const TIMES = {
  ...{ type: "service", service: { tier: "standard", name: "Service visit", minutes: 90 }, add_ons: [], price },
  ...{ change_notice_hours: 24, opens: PAID.date, last: PAID.date },
  days: [
    {
      ...{ date: PAID.date, price },
      windows: [{ window: "morning", start: "09:00", end: "12:00", open: true, change_charged: false }],
      starts: [
        {
          ...{ time: "09:00", starts_at: PAID.starts_at, arrives_by: PAID.arrives_by },
          ...{ open: true, change_charged: false, recommended: false },
        },
      ],
    },
  ],
};
const profileOf = (address: Address) => ({
  ...{ name: "Rohit Malhotra", mobile: "+91 98xxx x4417", consents: [], number_change_decided: null },
  ...{ deletion: null, deletion_rejected: null, address, care_person: null },
  care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
  ...{ address_given_to_ops: null, address_pinned: false, grievances: [], number_change: null },
});
const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });
const lost = () => Promise.reject(new TypeError("no network"));

/** What the API holds, what it was sent, and what waits for an answer. */
let stored: Address;
let sent: string[];
/** A save kept, its answer lost, and no read to say so. */
let isLost: boolean;
let letsGo: (how: "gone" | "refused" | "lost") => void;
let page: HTMLElement;
let root: Root;

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  window.history.replaceState(null, "");
  [stored, sent, isLost] = [OLD, [], false];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function review(hold: Hold) {
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url, init) => {
      const { pathname } = new URL(url, "https://app.maneman.test");
      if (pathname === "/api/me") return refusal("unavailable", 503);
      const call = `${(init.method ?? "GET").toUpperCase()} ${pathname}`;
      sent.push(call);
      if (call === "GET /api/availability") return Response.json(TIMES);
      if (call === "POST /api/holds") return Response.json(hold, { status: 201 });
      if (call === "GET /api/profile") return isLost ? lost() : Response.json(profileOf(stored));
      if (call === "PATCH /api/profile/address") {
        const { session_token: _, ...address } = JSON.parse(init.body as string) as Address & { session_token: string };
        stored = { ...OLD, ...address };
        return isLost ? lost() : Response.json(stored);
      }
      if (call === `GET /api/holds/${hold.id}`) return Response.json({ ...hold, state: "expired" });
      if (call !== `DELETE /api/holds/${hold.id}`) return undefined;
      return new Promise((done, fail) => {
        letsGo = (how) => {
          if (how === "lost") fail(new TypeError("no network"));
          else done(how === "gone" ? new Response(null, { status: 204 }) : refusal("unavailable", 503));
        };
      });
    }),
  );
  const session = {
    ...{ me: { guarantee_days: 30, credits: null, hair_system: null }, refresh: vi.fn() },
  } as unknown as ContextType<typeof SessionContext>;
  act(() => {
    root.render(
      createElement(
        SessionContext,
        { value: session },
        createElement(BookingSheet, { type: "service", onClose: vi.fn() }),
      ),
    );
  });
  await settle();
  await press("Choose Tue 20 Oct 2026, 9:00 am");
  await press(booking.when.continue);
  await press(booking.pay.changeAddress);
}

const settle = async () => {
  await answered();
  await answered();
};
const buttons = () => [...document.querySelectorAll("button")];
const nameOf = (each: Element) =>
  (each.getAttribute("aria-label") ?? each.textContent).replaceAll("\u00a0", " ").trim();
async function press(name: string) {
  const button = buttons().findLast((each) => nameOf(each) === name);
  if (button === undefined) throw new Error(`no "${name}" among ${buttons().map(nameOf).join(", ")}`);
  act(() => {
    button.click();
  });
  await settle();
}
const form = () => document.querySelector("form#address-form");
const line1Box = () => document.querySelector<HTMLInputElement>("#address-line1");
function types(line1: string) {
  const box = line1Box();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, line1);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function saves(line1: string) {
  types(line1);
  await press(booking.address.save);
}
/** What would book the time held, or lead off it, and the address it was held at. */
const ofTheReview = () => [
  ...buttons()
    .map(nameOf)
    .filter(
      (name) => [booking.pay.changeAddress, booking.pay.confirm, "Back"].includes(name) || name.startsWith("Pay"),
    ),
  ...(document.body.textContent.includes(OLD.line1) ? [OLD.line1] : []),
];

const WAYS = ["saved", "left after a save not answered"] as const;
const ENDS = ["gone", "refused", "lost"] as const;
it.each(
  [PAID, FREE].flatMap((hold) => WAYS.flatMap((way) => ENDS.map((end) => [hold === FREE, way, end, hold] as const))),
)(
  "a time held (free: %s), the address %s: nothing of it stands as it is let go, then %s",
  async (_, way, end, hold) => {
    await review(hold);
    // They stand beneath the sheet, or the reading below would prove nothing.
    expect(ofTheReview()).toEqual(
      expect.arrayContaining([OLD.line1, booking.pay.changeAddress, hold === FREE ? booking.pay.confirm : "Back"]),
    );
    isLost = way !== "saved";
    await saves("Fern Court");
    expect(form() !== null).toBe(isLost);
    if (isLost) await press(profile.form.cancel);
    isLost = false;
    expect(form()).toBeNull();
    expect(ofTheReview()).toEqual([]);
    const before = sent.length;
    letsGo(end);
    await settle();
    expect(sent.slice(before)).toEqual(["GET /api/availability", "GET /api/profile"]);
    expect(document.body.textContent).toContain(booking.when.title);
    expect(sent).not.toContain("POST /api/bookings");
  },
);

it.each([PAID, FREE].flatMap((hold) => (["left", "saved"] as const).map((way) => [hold === FREE, way, hold] as const)))(
  "a time held (free: %s) that runs out as the address is typed: the words stay, and then, %s",
  async (_, way, hold) => {
    await review(hold);
    types("Fern Court");
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(hold.expires_at) + 1);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();
    expect(line1Box()?.value).toBe("Fern Court");
    expect(document.body.textContent).toContain(booking.expired.title);
    // What changed is beneath the address's sheet, which takes a tap at once.
    const beneath = form()?.closest("dialog")?.parentElement?.closest("dialog");
    expect(beneath?.hasAttribute("data-unread")).toBe(false);
    if (way === "left") {
      await press(profile.form.cancel);
      expect(form()).toBeNull();
      expect(document.body.textContent).toContain(booking.expired.title);
    } else {
      await press(booking.address.save);
      expect(form()).toBeNull();
      expect(document.body.textContent).not.toContain(booking.expired.title);
      letsGo("gone");
      await settle();
      expect(document.body.textContent).toContain(booking.when.title);
    }
    expect(ofTheReview()).toEqual([]);
    expect(sent).not.toContain("POST /api/bookings");
  },
);

it("two reads of the times, answered the other way round: the address on the review is the last read’s", async () => {
  const reads: ((address: Address) => void)[] = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url, init) => {
      if (url === "/api/me") return refusal("unavailable", 503);
      if (init.method === "PATCH") return Response.json(OLD);
      if (!url.startsWith("/api/profile")) return Response.json(TIMES);
      return new Promise((done) => {
        reads.push((address) => {
          done(Response.json(profileOf(address)));
        });
      });
    }),
  );
  const wanted = { type: "service" } as const;
  const hook = renderHook(() =>
    useSheetData({
      ...{ dispatch: vi.fn(), movingId: undefined, firstDay: undefined, offeredDate: undefined },
      ...{ offeredWindow: undefined, wanted, setWanted: vi.fn() },
    }),
  );
  await settle();
  // A read is shared by all who ask, until something is written.
  await api.saveAddress({ ...OLD, flat: "House 12", session_token: crypto.randomUUID() });
  act(() => {
    void hook.current().load(wanted);
  });
  await settle();
  expect(reads).toHaveLength(2);
  reads[1]?.({ ...OLD, flat: "House 12" });
  await settle();
  reads[0]?.(OLD);
  await settle();
  expect(hook.current().address?.flat).toBe("House 12");
  hook.unmount();
});
