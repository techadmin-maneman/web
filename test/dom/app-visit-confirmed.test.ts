// "Confirmed" beside how far off a visit is (apps/app/src/home/VisitCard.tsx): said of one booked and not begun, and
// not while a move of it is asked of the client.

import { act, createElement, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { home } from "../../apps/app/src/content.ts";
import { VisitCard } from "../../apps/app/src/home/VisitCard.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";

const VISIT = {
  ...{ id: "v1", type: "service", service: null, status: "scheduled", stage: "booked", date: "2027-03-05" },
  ...{ starts_at: "2027-03-05T06:30:00.000Z", arrives_by: "2027-03-05T07:00:00.000Z", length_minutes: 90 },
  ...{ place: "Gurgaon 122018", technician: null, technician_pending: false, client_note: null, add_ons: [] },
  ...{ one_visit: null, pay_at_visit: null, paid: false, covered: null, proposed_move: null },
};
const MOVE = { date: "2027-03-08", hours: { start: "12:00", end: "12:30" }, technician: null };

it.each([
  ["booked", {}, true],
  ["asked to move", { proposed_move: MOVE }, false],
  ["begun", { stage: "in_progress" }, false],
  ["of no stage known", { stage: null }, false],
])("is said or not of a visit %s", (_, over, said) => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const page = document.createElement("div");
  const root = createRoot(page);
  const me = { booking: { self_serve_kinds: [], pay_before_fit: false } };
  const session = { me, offline: false } as unknown as ContextType<typeof SessionContext>;
  const card = createElement(VisitCard, { visit: { ...VISIT, ...over } as never });
  act(() => {
    root.render(createElement(SessionContext, { value: session }, card));
  });
  expect(page.textContent.includes(home.confirmed)).toBe(said);
  act(() => {
    root.unmount();
  });
});
