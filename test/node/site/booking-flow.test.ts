// The booking pages' flow (site/src/islands/invite/flow.ts): where each thing the visitor does takes the page, and
// what Back and Forward and a reload show.

import { describe, expect, it } from "vitest";
import { questionsOf, type Answered, type Booking, type Listing } from "../../../site/src/islands/invite/outcomes.ts";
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
  plan: "consultation",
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
    questions: { token: "t", stage: true, remedies: true, skin: true },
    person_key: null,
  },
  mobile: "98100 00002",
  code: null,
  paysInApp: false,
};
const ANSWERS = { stage: "IV", remedies: ["minoxidil"], skin: "" } as const;
const LISTING: Listing = { area: "Bandra", credits: false, invite: "valid", pincode: "400050", alerted: true };
const SERVED = { pincode: "122018", served: true, area: "Sector 65", city: "Gurgaon", own_patch_sold: true };
const UNSERVED = { pincode: "400050", served: false, area: "Bandra", city: "Mumbai", own_patch_sold: false };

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

  // ADR 0395: the questions open over the confirmation, and Back returns to it.
  it("opens the questions from the confirmation, and keeps what was filled in over Back and Forward", () => {
    const asking = after(
      { type: "booked", booking: BOOKING },
      { type: "asked" },
      { type: "answering", answers: ANSWERS },
    );
    expect(asking).toMatchObject({ view: "questions", answers: ANSWERS, answered: false });
    const back = flow(asking, { type: "historyMoved", step: "done" });
    expect(back).toMatchObject({ view: "booked", answers: ANSWERS, answered: false });
    expect(flow(back, { type: "historyMoved", step: "questions" })).toMatchObject({
      view: "questions",
      answers: ANSWERS,
    });
    expect(flow(asking, { type: "questionsLeft" })).toMatchObject({ view: "booked", answers: ANSWERS });
  });

  it("thanks them once answered, and asks no more, Forward included", () => {
    const sent = after({ type: "booked", booking: BOOKING }, { type: "asked" }, { type: "answered" });
    expect(sent).toMatchObject({ view: "booked", answered: true });
    expect(flow(sent, { type: "historyMoved", step: "questions" }).view).toBe("booked");
  });

  it("takes answers that land once they have gone back, where they are", () => {
    const back = after(
      { type: "booked", booking: BOOKING },
      { type: "asked" },
      { type: "historyMoved", step: "address" },
      { type: "answered" },
    );
    expect(back).toMatchObject({ view: "arrival", step: "address", answered: true });
    expect(flow(back, { type: "historyMoved", step: "done" })).toMatchObject({ view: "booked", answered: true });
  });

  it("says they did not send, on the confirmation and on the questions, until they are sent again", () => {
    const failed = after(
      { type: "booked", booking: BOOKING },
      { type: "asked" },
      { type: "answering", answers: ANSWERS },
      { type: "sending" },
      { type: "historyMoved", step: "done" },
      { type: "notSent" },
    );
    expect(failed).toMatchObject({ view: "booked", answers: ANSWERS, answered: false, failed: true });
    const again = flow(failed, { type: "historyMoved", step: "questions" });
    expect(again).toMatchObject({ view: "questions", answers: ANSWERS, failed: true });
    expect(flow(again, { type: "sending" }).failed).toBe(false);
    expect(flow(failed, { type: "booked", booking: BOOKING }).failed).toBe(false);
  });

  it("asks afresh of another booking", () => {
    const again = after(
      { type: "booked", booking: BOOKING },
      { type: "answering", answers: ANSWERS },
      { type: "answered" },
      { type: "booked", booking: BOOKING },
    );
    expect(again).toMatchObject({ answers: { stage: null, remedies: [], skin: "" }, answered: false });
  });

  it("opens no questions it does not hold: after a reload, or where the booking asks none", () => {
    expect(after({ type: "historyMoved", step: "questions" })).toMatchObject({ view: "arrival", step: "form" });
    const asksNone = { ...BOOKING, result: { ...BOOKING.result, questions: null } } as Booking;
    const booked = after({ type: "booked", booking: asksNone });
    expect(flow(booked, { type: "historyMoved", step: "questions" }).view).toBe("booked");
    expect(questionsOf(asksNone.result)).toBeNull();
  });

  // Sent again under its key, a booking is answered as the build before answered it.
  it("asks nothing where the answer says nothing of questions", () => {
    const { questions: _, ...before } = BOOKING.result as Answered;
    expect(questionsOf(before as Answered)).toBeNull();
  });

  it("resumes a reloaded step with the name and number the tab kept, and keeps its own where the tab has none", () => {
    const chosen = { type: "resumed", step: "form", person: PERSON, plan: "own_patch" } as const;
    expect(after(chosen)).toMatchObject({ step: "form", kept: PERSON, plan: "own_patch" });
    const kept = after(
      { type: "kept", person: PERSON, answer: SERVED },
      { type: "resumed", step: "address", person: null, plan: "consultation" },
    );
    expect(kept.kept).toEqual(PERSON);
  });
});
