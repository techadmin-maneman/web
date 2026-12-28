// What the console shows of a client once erased: their page
// once read "We could not load this. Try again", which reads as a fault, and a deletion decided in the queue said
// nothing at all. Every name and number here is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientVisit, DeletionRequest, ErasedClientRecord } from "../../apps/ops/src/api.ts";
import { ClientScreen } from "../../apps/ops/src/clients/ClientScreen.tsx";
import { ErasedRecord } from "../../apps/ops/src/clients/Erase.tsx";
import { DeletionsScreen } from "../../apps/ops/src/deletion-requests/DeletionsScreen.tsx";
import { recentClients, rememberClient } from "../../apps/ops/src/lib/client-search.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";

const visit = (changes: Partial<ClientVisit>): ClientVisit => ({
  id: "22222222-2222-4222-8222-222222222222",
  date: "2026-09-10",
  window_label: "morning",
  window_hours: { start: "09:00", end: "12:00" },
  starts_at: "2026-09-10T04:30:00.000Z",
  ends_at: "2026-09-10T07:30:00.000Z",
  arrives_by: "2026-09-10T05:00:00.000Z",
  length_minutes: 180,
  type: "service",
  service: null,
  status: "completed",
  not_home: false,
  add_ons: [],
  stage: null,
  prepaid: true,
  technician: { name: "Imran Qureshi", initials: "IQ" },
  technician_pending: false,
  place: "Gurgaon 122018",
  one_visit: null,
  client_note: null,
  outcome: "done",
  closed_without_follow_up: null,
  lost_reason: null,
  not_fitted_reason: null,
  cannot_service: false,
  going_ahead: null,
  discount_code: null,
  price_open: false,
  on_a_call: { booked: null, moved: null },
  requested_code: null,
  pay_at_visit: null,
  proposed_move: null,
  latest_update: null,
  step: null,
  waits_until: null,
  sign_off: null,
  fit_approval: null,
  ...changes,
});

/** Erased on 2 October 2026, with a visit still to come that ops erased despite, a visit done and its payment. */
const ERASED: ErasedClientRecord = {
  id: PERSON,
  erased_at: "2026-10-02T06:00:00.000Z",
  visits: {
    upcoming: [
      visit({
        id: "22222222-2222-4222-8222-222222222223",
        date: "2027-09-25",
        starts_at: "2027-09-25T03:30:00.000Z",
        ends_at: "2027-09-25T06:30:00.000Z",
        arrives_by: "2027-09-25T04:00:00.000Z",
        status: "scheduled",
        not_home: false,
        add_ons: [],
        stage: "booked",
        outcome: null,
      }),
    ],
    past: [visit({})],
  },
  payments: [
    {
      kind: "payment",
      id: "55555555-5555-4555-8555-555555555555",
      date: "2026-09-09",
      amount: 236000,
      amount_ex_gst: 200000,
      gst_percent: 18,
      visit: { id: "22222222-2222-4222-8222-222222222222", date: "2026-09-10", type: "service" },
      booking: null,
      custom_order: false,
      status: "captured",
      method: "upi",
      reference: "MM-2026-0841",
      refunded_amount: 0,
      refunds: { given_back: 0, sent: 0, failed: 0, asked: 0 },
      utr: null,
      purpose: "visit",
      hair_system: null,
      charge: null,
      no_show: null,
      discount_code: null,
    },
  ],
  payment_links: [],
  invoices: [],
};

const REQUEST: DeletionRequest = {
  id: "33333333-3333-4333-8333-333333333333",
  person_id: PERSON,
  name: "Rohit Malhotra",
  mobile: "+919810000001",
  requested_at: "2026-09-30T06:00:00.000Z",
  due: "2026-10-07T06:00:00.000Z",
  booked_since: null,
  settle_first: null,
};

let page: HTMLElement;
let root: Root;
let answers: Map<string, () => Response>;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  answers = new Map();
  // Anything not answered here is refused, as the API refuses a call it cannot serve.
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: { method?: string }) => {
      const path = new URL(url, "https://ops.maneman.test").pathname;
      const reply = answers.get(`${init?.method ?? "GET"} ${path}`);
      const refused = () => Response.json({ error: { code: "unavailable", request_id: "request-1" } }, { status: 503 });
      return Promise.resolve((reply ?? refused)());
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

async function show(element: React.ReactElement) {
  act(() => {
    root.render(element);
  });
  await answered();
}

const buttonNamed = (name: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === name);

describe("an erased client’s page", () => {
  it("says when they were erased, and keeps their visits and money, with nothing to call or message", async () => {
    await show(
      createElement(ErasedRecord, { record: ERASED, onCode: () => undefined, onChanged: () => Promise.resolve() }),
    );

    expect(plain(page.querySelector("h2")?.textContent)).toBe("Erased client");
    expect(plain(page.textContent)).toContain("Erased on 2 Oct 2026.");
    expect(page.textContent).toContain("MM-2026-0841");
    expect(page.textContent).toContain("Imran Qureshi");
    expect(page.textContent).not.toContain("could not load");
    expect(page.textContent).not.toContain("erased:");
    expect(page.querySelector('a[href^="tel:"], a[href*="wa.me"]')).toBeNull();
  });

  it("lets ops cancel a visit still to come, as erasing despite one promised", async () => {
    await show(
      createElement(ErasedRecord, { record: ERASED, onCode: () => undefined, onChanged: () => Promise.resolve() }),
    );

    expect(buttonNamed("Cancel")).toBeDefined();
  });
});

describe("the clients opened lately", () => {
  it("lets one erased since go, as their record is opened", async () => {
    rememberClient({ id: PERSON, name: "Rohit Malhotra", stage: "active", notAClient: false });
    expect(recentClients()).toHaveLength(1);
    answers.set(`GET /api/clients/${PERSON}`, () => Response.json(ERASED));
    await show(createElement(ClientScreen, { clientId: PERSON, tab: "visits" }));
    await answered();
    expect(page.textContent).toContain("Erased client");
    expect(recentClients()).toEqual([]);
  });
});

describe("a deletion decided in the list", () => {
  drawMessages();
  it("says the client is erased, and what follows", async () => {
    openDialogsAsJsdomCan();
    rememberClient({ id: PERSON, name: "Rohit Malhotra", stage: "active", notAClient: false });
    answers.set("GET /api/deletion-requests", () => Response.json({ requests: [REQUEST] }));
    answers.set(`POST /api/deletion-requests/${REQUEST.id}/decision`, () => Response.json({ state: "done" }));
    await show(createElement(DeletionsScreen));

    // The row's Erase opens the erasure's confirmation in a drawer, which is drawn on the document's body.
    act(() => {
      buttonNamed("Erase")?.click();
    });
    const ticks = [...document.querySelectorAll("label")].filter(
      (label) =>
        label.textContent.includes("confirmed this with the client") ||
        label.textContent.includes("deleted their chat"),
    );
    act(() => {
      for (const tick of ticks) tick.click();
    });
    await act(async () => {
      buttonNamed(`Erase ${REQUEST.name}`)?.click();
      await answered();
    });

    expect(document.querySelector('[role="status"]')?.textContent).toBe("Client erased.");
    expect(page.textContent).toContain("No deletion requests.");
    expect(page.textContent).not.toContain("Rohit Malhotra");
    expect(recentClients()).toEqual([]);
  });
});
