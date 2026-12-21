// Where a technician's job stands (apps/tech/src/lib/progress.ts): read from
// what the API says has landed and what the phone still holds, it decides what
// the card offers, so a started job never offers a no-show and a job ops moved
// offers nothing to press on with.

import { describe, expect, it } from "vitest";
import type { CheckIn, Job } from "../../../apps/tech/src/api.ts";
import {
  arrivedAt,
  choiceOf,
  closed,
  declinedTheFit,
  done,
  nextStep,
  rowState,
  sentBackFor,
  stageOf,
  stepsToFix,
  theWait,
} from "../../../apps/tech/src/lib/progress.ts";
import type { Queued } from "../../../apps/tech/src/store/replay.ts";

const TODAY = "2030-09-19";

const job = (over: Partial<Job> = {}, progress: Partial<Job["progress"]> = {}): Job => ({
  id: "a",
  day: "today",
  date: TODAY,
  starts_at: "2030-09-19T04:00:00.000Z",
  arrives_by: "2030-09-19T04:30:00.000Z",
  ends_at: null,
  window_label: "morning",
  type: "service",
  one_visit: false,
  service: null,
  sector: "Sector 65",
  status: "scheduled",
  badge: "prepaid",
  slots: 1,
  minutes: 90,
  unlocked: true,
  unlocks_at: "2030-09-18T12:30:00.000Z",
  client_name: null,
  address: null,
  access_notes: null,
  client: null,
  progress: {
    checked_in_at: null,
    wait_ends_at: null,
    distance_m: null,
    started_at: null,
    steps_done: [],
    outcome: null,
    ...progress,
  },
  no_show_wait_min: 15,
  checkin_radius_m: 200,
  checkin_from: "2030-09-19T03:00:00.000Z",
  pieces: [],
  last_visit: null,
  reminder: null,
  steps: ["before_photos", "checklist", "consumables", "after_photos", "outcome"],
  birth_year: null,
  client_alerts: [],
  handoff: null,
  sent_back: [],
  reschedule_asked: null,
  booked_via: null,
  sign_off: null,
  pay_before_fit: false,
  fit_approval: null,
  own_patch: null,
  may_be_service: false,
  advance: null,
  current_patch: null,
  service_every: null,
  client_visits: { count: 0, first: null },
  checklist: [],
  checklist_if_declined: [],
  partial_reasons: [],
  lost_reasons: [],
  not_fitted_reasons: [],
  failure_reasons: [],
  consumables: [],
  kit_hair_systems: [],
  products: [],
  payment_link: null,
  discount_code: null,
  client_choice: null,
  profile: null,
  ...over,
});

let seq = 0;
const queued = (kind: Queued["kind"], over: Partial<Queued> = {}): Queued => {
  seq += 1;
  return {
    seq,
    id: `event-${String(seq)}`,
    job_id: "a",
    kind,
    path: `/tech/jobs/a/${kind}`,
    body: null,
    queued_at: Date.parse("2030-09-19T04:05:00.000Z"),
    state: "waiting",
    note: null,
    fields: [],
    starts_at: null,
    moved: null,
    request_id: null,
    attempts: 0,
    next_at: null,
    ...over,
  };
};

describe("what the job has done", () => {
  it("counts what landed and what the phone is still holding, and not what the API stopped", () => {
    const landed = job({}, { checked_in_at: "t", started_at: "t", steps_done: ["before_photos"] });
    const holding = [queued("checklist"), queued("consumables", { state: "refused" })];

    expect([...done(landed, holding)].sort()).toEqual(["before_photos", "check_in", "checklist", "start"]);
    expect(nextStep(landed, holding)).toBe("consumables");
  });

  it("is closed by an outcome that landed, or one waiting on the phone, and not by one the API refused", () => {
    expect(closed(job({}, { outcome: "done" }), [])).toBe(true);
    expect(closed(job(), [queued("no_show")])).toBe(true);
    expect(closed(job(), [queued("no_show", { state: "refused" })])).toBe(false);
  });
});

// A step ops sent back (docs/decisions/0246-closed-and-sent-back.md).
describe("a step ops sent back", () => {
  const closedVisit = job(
    { sent_back: [{ kind: "consumables", reason: "Count the strips again", sent_at: "2030-09-19T08:00:00.000Z" }] },
    {
      checked_in_at: "t",
      started_at: "t",
      steps_done: ["before_photos", "checklist", "consumables", "after_photos", "outcome"],
      outcome: "done",
    },
  );

  it("is to do again on a closed visit, says why, and is done once the phone sends it again", () => {
    expect(done(closedVisit, []).has("consumables")).toBe(false);
    expect(sentBackFor(closedVisit, [], "consumables")).toBe("Count the strips again");
    expect(stepsToFix(closedVisit, [])).toEqual(["consumables"]);

    const resent = [queued("consumables")];
    expect(done(closedVisit, resent).has("consumables")).toBe(true);
    expect(sentBackFor(closedVisit, resent, "consumables")).toBeNull();
    expect(stepsToFix(closedVisit, resent)).toEqual([]);
  });

  it("leaves every other step as it was", () => {
    expect(sentBackFor(closedVisit, [], "checklist")).toBeNull();
    expect(done(closedVisit, []).has("checklist")).toBe(true);
  });
});

// The checklist, the outcome and the close-out of a one visit follow what the client decided.
describe("a one visit’s choice", () => {
  const oneVisit = (choice: Job["client_choice"] = null) =>
    job({ type: "first_fit", one_visit: true, client_choice: choice });

  it("is the piece step still on the phone, ahead of the one that landed", () => {
    const held = [queued("piece", { body: { declined: true } })];
    expect(choiceOf(oneVisit({ product: "natural" }), held)).toEqual({ declined: true });
    expect(declinedTheFit(oneVisit(), held)).toBe(true);
  });

  it("is the product chosen, with the piece the phone still holds", () => {
    const held = [queued("piece", { body: { piece_code: "MM-NAT-5120-A", product: "natural" } })];
    expect(choiceOf(oneVisit(), held)).toEqual({ product: "natural" });
    expect(declinedTheFit(oneVisit(), held)).toBe(false);
  });

  it("is the one that landed once the phone holds no piece step, and not one the API stopped", () => {
    expect(choiceOf(oneVisit({ declined: true }), [])).toEqual({ declined: true });
    const stopped = [queued("piece", { body: { declined: true }, state: "superseded" })];
    expect(choiceOf(oneVisit({ product: "natural" }), stopped)).toEqual({ product: "natural" });
  });

  it("is unknown before the piece step, and never a decline on any other visit", () => {
    expect(choiceOf(oneVisit(), [])).toBeNull();
    expect(declinedTheFit(oneVisit(), [])).toBe(false);
    expect(declinedTheFit(job(), [queued("piece", { body: { declined: true } })])).toBe(false);
  });
});

describe("the stage a card is at", () => {
  it("is locked before the day before", () => {
    expect(stageOf(job({ unlocked: false }), [], TODAY)).toBe("locked");
  });

  it("is changed once ops moved it under the phone, whatever else it has done", () => {
    const moved = [queued("start", { state: "superseded", fields: ["technician"] })];
    expect(stageOf(job({}, { checked_in_at: "t" }), moved, TODAY)).toBe("changed");
  });

  it("is started once the job starts, so the door’s no-show and Start job are gone", () => {
    expect(stageOf(job({}, { checked_in_at: "t", started_at: "t" }), [], TODAY)).toBe("started");
    expect(stageOf(job({}, { checked_in_at: "t" }), [queued("start")], TODAY)).toBe("started");
  });

  it("is closed once there is an outcome", () => {
    expect(stageOf(job({}, { started_at: "t", outcome: "partial" }), [], TODAY)).toBe("closed");
  });

  it("is not today for tomorrow’s unlocked job, which cannot be checked in to yet", () => {
    expect(stageOf(job({ date: "2030-09-20" }), [], TODAY)).toBe("not_today");
  });

  it("is at the door otherwise", () => {
    expect(stageOf(job(), [], TODAY)).toBe("door");
    expect(stageOf(job({}, { checked_in_at: "t" }), [], TODAY)).toBe("door");
  });
});

// Today's list said "In progress" for a job its card had closed, and nothing for one begun offline.
describe("where a row of the day’s list stands", () => {
  it("is closed once the close-out landed, though the visit’s status has not caught up", () => {
    const closedOnAnotherPhone = job({ status: "in_progress" }, { started_at: "t", outcome: "done" });
    expect(rowState(closedOnAnotherPhone, [], undefined)).toBe("closed");
    expect(stageOf(closedOnAnotherPhone, [], TODAY)).toBe("closed");
  });

  it("is in progress once the start landed, before the visit’s status says so", () => {
    expect(rowState(job({}, { started_at: "t" }), [], undefined)).toBe("in_progress");
  });

  it("goes by what a write’s answer said since the list was read", () => {
    expect(rowState(job(), [], { started_at: "t", outcome: null, arrived: true })).toBe("in_progress");
    expect(rowState(job({}, { started_at: "t" }), [], { started_at: "t", outcome: "partial", arrived: true })).toBe(
      "closed",
    );
  });

  it("is at the door once this phone checked in, until the job starts or closes", () => {
    expect(rowState(job(), [], { started_at: null, outcome: null, arrived: true })).toBe("at_the_door");
    expect(rowState(job(), [], { started_at: null, outcome: null, arrived: false })).toBeNull();
    expect(rowState(job(), [queued("start")], { started_at: null, outcome: null, arrived: true })).toBe("in_progress");
  });

  it("counts the phone’s writes still on their way, and not those the API stopped, as the card does", () => {
    const begun = job({}, { started_at: "t" });
    const refused = [queued("outcome", { body: { outcome: "done" }, state: "refused" })];

    expect(rowState(job(), [queued("start")], undefined)).toBe("in_progress");
    expect(rowState(job(), [queued("no_show")], undefined)).toBe("closed");
    expect(rowState(begun, [queued("outcome", { body: { outcome: "done" } })], undefined)).toBe("closed");
    expect(rowState(begun, refused, undefined)).toBe("in_progress");
    expect(stageOf(begun, refused, TODAY)).toBe("started");
    expect(rowState(job(), [queued("start", { state: "superseded" })], undefined)).toBeNull();
  });

  it("falls back on the visit’s status, and is nothing for a job not begun", () => {
    expect(rowState(job({ status: "completed" }), [], undefined)).toBe("closed");
    expect(rowState(job({ status: "terminated" }), [], undefined)).toBe("closed");
    expect(rowState(job({ status: "in_progress" }), [], undefined)).toBe("in_progress");
    expect(rowState(job(), [], undefined)).toBeNull();
  });
});

describe("when the technician checked in, which a visit's length runs from", () => {
  const answer = (passed: boolean, at: string): CheckIn => ({
    passed,
    distance_m: passed ? 40 : 1400,
    radius_m: 200,
    checked_in_at: at,
    wait_ends_at: null,
    accepted: null,
  });

  it("is the card's, where the card says", () => {
    const card = job({}, { checked_in_at: "2030-09-19T04:00:00.000Z" });
    expect(arrivedAt(card, answer(true, "2030-09-19T03:00:00.000Z"), [])).toBe(Date.parse("2030-09-19T04:00:00.000Z"));
  });

  it("is the API's answer where it passed and the card was not read again", () => {
    expect(arrivedAt(job(), answer(true, "2030-09-19T04:01:00.000Z"), [queued("check_in")])).toBe(
      Date.parse("2030-09-19T04:01:00.000Z"),
    );
  });

  it("is never a refused check-in's: the one queued after it with no signal stands", () => {
    // Refused at 3:30 as too far, then checked in again with no signal at 4:05.
    expect(arrivedAt(job(), answer(false, "2030-09-19T03:30:00.000Z"), [queued("check_in")])).toBe(
      Date.parse("2030-09-19T04:05:00.000Z"),
    );
    expect(arrivedAt(job(), answer(false, "2030-09-19T03:30:00.000Z"), [])).toBeNull();
  });

  it("is never a tap the API refused as early, still queued: the one on its way after it stands", () => {
    const early = queued("check_in", { state: "early", queued_at: Date.parse("2030-09-19T03:40:00.000Z") });
    const again = queued("check_in", { queued_at: Date.parse("2030-09-19T04:05:00.000Z") });
    expect(arrivedAt(job(), null, [early, again])).toBe(Date.parse("2030-09-19T04:05:00.000Z"));
    expect(arrivedAt(job(), null, [early])).toBeNull();
  });
});

describe("the no-show wait", () => {
  const answered: CheckIn = {
    passed: true,
    distance_m: 40,
    radius_m: 200,
    checked_in_at: "2030-09-19T04:05:00.000Z",
    wait_ends_at: "2030-09-19T04:20:00.000Z",
    accepted: null,
  };

  it("runs to the end the check-in’s answer gave, which the API holds too", () => {
    expect(theWait(job(), [], answered)).toEqual({ endsAt: Date.parse("2030-09-19T04:20:00.000Z"), confirmed: true });
  });

  it("runs to the end the card gives when the phone lost its own copy", () => {
    const card = job({}, { checked_in_at: "t", wait_ends_at: "2030-09-19T04:21:00.000Z" });
    expect(theWait(card, [], null)).toEqual({ endsAt: Date.parse("2030-09-19T04:21:00.000Z"), confirmed: true });
  });

  it("counts from the tap when the check-in is still on the phone, and is not ours to close on yet", () => {
    const tapped = queued("check_in");
    expect(theWait(job(), [tapped], null)).toEqual({ endsAt: tapped.queued_at + 15 * 60_000, confirmed: false });
  });

  it("counts from the booked start for a tap still on the phone that came before it", () => {
    const early = queued("check_in", { queued_at: Date.parse("2030-09-19T03:20:00.000Z") });
    expect(theWait(job(), [early], null)).toEqual({
      endsAt: Date.parse("2030-09-19T04:15:00.000Z"),
      confirmed: false,
    });
  });

  it("has no end before any check-in, and none from one that failed", () => {
    expect(theWait(job(), [], null)).toEqual({ endsAt: null, confirmed: false });
    expect(theWait(job(), [], { ...answered, passed: false, wait_ends_at: null })).toEqual({
      endsAt: null,
      confirmed: false,
    });
  });
});
