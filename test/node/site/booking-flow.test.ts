// The booking pages' flow (site/src/islands/invite/flow.ts): where each thing the visitor does takes the page, and
// what Back and Forward and a reload show.

import { describe, expect, it } from "vitest";
import type { Booking, Listing } from "../../../site/src/islands/invite/outcomes.ts";
import {
  BOOK_STEPS,
  bookStepAt,
  flow,
  holdsConfirmation,
  OPENED,
  type FlowEvent,
} from "../../../site/src/islands/invite/flow.ts";

const PERSON = { name: "Karan Bhatia", mobile: "98100 00002", consent: true, terms: true };
const BOOKING: Booking = {
  result: {
    state: "booked",
    date: "2026-10-16",
    window: "morning",
    hours: { start: "09:00", end: "12:00" },
    starts_at: "2026-10-16T03:30:00.000Z",
    arrives_by: "2026-10-16T04:00:00.000Z",
    area: "Sector 65",
    credits: false,
    invite: "valid",
    one_visit: false,
    person_key: null,
  },
  mobile: "98100 00002",
  code: null,
  paysInApp: false,
};
const LISTING: Listing = { area: "Bandra", credits: false, invite: "valid", pincode: "400050", alerted: true };
const SERVED = { pincode: "122018", served: true, area: "Sector 65", city: "Gurgaon" };
const UNSERVED = { pincode: "400050", served: false, area: "Bandra", city: "Mumbai" };

const after = (...events: FlowEvent[]) => events.reduce(flow, OPENED);

describe("the booking pages' flow", () => {
  it("opens at the start, asking for the consultation", () => {
    expect(OPENED).toMatchObject({ view: "arrival", step: "start", kept: null, plan: "consultation" });
  });

  // The first step proves the number and asks the pincode; Book keeps them and goes on (ADR 0363).
  it("keeps /book’s name and number at Book, then goes on to the visit and the address", () => {
    const kept = after({ type: "kept", person: PERSON, answer: SERVED });
    expect(kept).toMatchObject({ step: "form", kept: PERSON, keptFor: "122018" });
    expect(after({ type: "kept", person: PERSON, answer: SERVED }, { type: "stepped", step: "address" }).step).toBe(
      "address",
    );
  });

  // Back to the first page and Book again for the same pincode tells the ads nothing new.
  it("remembers the served pincode Book went on with, and none for the list", () => {
    expect(after({ type: "kept", person: PERSON, answer: UNSERVED }).keptFor).toBeNull();
    const back = after({ type: "kept", person: PERSON, answer: SERVED }, { type: "historyMoved", step: "start" });
    expect(back).toMatchObject({ step: "start", kept: PERSON, keptFor: "122018" });
  });

  it("keeps the plan chosen whatever step the page moves to", () => {
    const state = after({ type: "planChosen", plan: "one_visit" }, { type: "historyMoved", step: "start" });
    expect(state.plan).toBe("one_visit");
  });

  it("counts /book’s three steps: the first page, then the visit or the list, then the address", () => {
    expect(BOOK_STEPS).toBe(3);
    expect(bookStepAt(true, SERVED, "start")).toBe(1);
    expect(bookStepAt(false, SERVED, "form")).toBe(2);
    expect(bookStepAt(false, UNSERVED, "form")).toBe(2);
    expect(bookStepAt(false, SERVED, "address")).toBe(3);
  });

  it("shows the confirmation once booked or listed, and only the newest", () => {
    const booked = after({ type: "booked", booking: BOOKING });
    expect(booked).toMatchObject({ view: "booked", booked: BOOKING, listed: null });
    const listed = flow(booked, { type: "listed", listing: LISTING });
    expect(listed).toMatchObject({ view: "listed", listed: LISTING, booked: null });
  });

  it("goes Back from the confirmation to the form, and Forward to the confirmation again", () => {
    const booked = after({ type: "kept", person: PERSON, answer: SERVED }, { type: "booked", booking: BOOKING });
    const back = flow(booked, { type: "historyMoved", step: "address" });
    expect(back).toMatchObject({ view: "arrival", step: "address", booked: BOOKING });
    expect(flow(back, { type: "historyMoved", step: "done" }).view).toBe("booked");
  });

  // A reload forgets the confirmation, so its history entry opens the form again.
  it("opens the form for a confirmation’s entry it no longer holds", () => {
    expect(holdsConfirmation(OPENED, "done")).toBe(false);
    expect(after({ type: "historyMoved", step: "done" })).toMatchObject({ view: "arrival", step: "form" });
  });

  it("resumes a reloaded step with the name and number the tab kept, and keeps its own where the tab has none", () => {
    expect(after({ type: "resumed", step: "form", person: PERSON })).toMatchObject({ step: "form", kept: PERSON });
    const kept = after(
      { type: "kept", person: PERSON, answer: SERVED },
      { type: "resumed", step: "address", person: null },
    );
    expect(kept.kept).toEqual(PERSON);
  });
});
