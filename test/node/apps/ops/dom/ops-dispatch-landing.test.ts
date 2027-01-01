// What the dispatch board says over itself after a move (apps/ops/src/dispatch/landing.ts), and what its search finds
// (apps/ops/src/dispatch/board-view.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block, Board, BoardRow } from "../../../../../apps/ops/src/api.ts";
import { answersTo, foundBy, weekOf } from "../../../../../apps/ops/src/dispatch/board-view.ts";
import type { BlockJob, Target } from "../../../../../apps/ops/src/dispatch/job.ts";
import { askedNotice, doneNotice, moveRefusal, staleWords } from "../../../../../apps/ops/src/dispatch/landing.ts";
import { dispatch } from "../../../../../apps/ops/src/content.ts";

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2025-09-19T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const ROHIT = {
  id: "p1",
  name: "Rohit Malhotra",
  mobile: "+91 98100 00001",
  whatsapp_visits: false,
  referred_by: null,
};

const block = (overrides: Partial<Block> = {}): Block => ({
  appointment_id: "a1",
  type: "service",
  one_visit: false,
  service: null,
  client: "Rohit M.",
  sector: "Sec 65",
  pincode: "122018",
  person: ROHIT,
  badge: "prepaid",
  slots: 1,
  minutes: 90,
  client_note: null,
  starts_at: "2025-09-19T03:30:00.000Z",
  window: "morning",
  window_hours: { start: "09:00", end: "12:00" },
  status: "scheduled",
  notice_hours: 24,
  untold: null,
  begun: null,
  proposal: null,
  draft: false,
  on_a_call: { booked: null, moved: null },
  drive_minutes: null,
  ...overrides,
});

const row = (id: string, name: string, blocks: Block[]): BoardRow => ({
  technician_id: id,
  name,
  initials: name.slice(0, 1),
  training_until: null,
  zone: null,
  days: [{ date: "2025-09-19", blocks }],
});

const IMRAN = row("t1", "Imran Qureshi", [block()]);
const SALIM = row("t2", "Salim Khan", []);

const board = (technicians: BoardRow[]): Board => ({
  version: 1,
  from: "2025-09-19",
  dates: ["2025-09-19"],
  city: null,
  cities: [],
  technicians,
  unassigned: [],
  utilisation: [],
  leave: [],
});

const JOB: BlockJob = { kind: "block", block: block(), technician: IMRAN, date: "2025-09-19" };
const TO_SALIM: Target = { technician: SALIM, date: "2025-09-20", window: "evening" };

describe("what a move says once it is sent", () => {
  it("names the technician and the window a refused move asked for", () => {
    expect(moveRefusal(JOB, TO_SALIM, "clash")).toBe(dispatch.landing.clash("Salim Khan", "Sat 20 Sep", "evening"));
    expect(moveRefusal(JOB, TO_SALIM, "does_not_fit")).toContain(dispatch.typeNames.service);
    expect(moveRefusal(JOB, TO_SALIM, "in_training")).toBe(dispatch.landing.inTraining("Salim Khan"));
    expect(moveRefusal(JOB, TO_SALIM, "switched_off")).toBe(dispatch.landing.switchedOff("Salim Khan"));
    expect(moveRefusal(JOB, TO_SALIM, "no_such_code")).toBe(dispatch.landing.errors.unknown);
  });

  it("asks for no call to a number that is somebody else's, and still lets the move be marked told", () => {
    const wrong = { ...JOB, block: block({ person: { ...ROHIT, number_wrong: true } }) };
    const moved = doneNotice(wrong, TO_SALIM, { move_id: "m1", client_notice: "call" });
    expect(moved).toMatchObject({ text: dispatch.landing.moved.numberWrong, call: { moveId: "m1" } });
    const asked = askedNotice(wrong, TO_SALIM, { client_notice: "call" } as Parameters<typeof askedNotice>[2]);
    expect(asked.text).toContain("Wrong number.");
    expect(asked.text).not.toContain("98100");
  });

  it("asks ops to call a client WhatsApp may not message, and carries the move to record the call", () => {
    const notice = doneNotice(JOB, TO_SALIM, { move_id: "m1", client_notice: "call" });
    expect(notice.call).toEqual({ moveId: "m1", name: "Rohit Malhotra" });
    expect(doneNotice(JOB, TO_SALIM, { move_id: "m1", client_notice: "messaged" }).call).toBeNull();
  });

  it("says where a job moved by someone else now is, or that it is still being moved", () => {
    const elsewhere = board([
      row("t1", "Imran Qureshi", []),
      row("t2", "Salim Khan", [block({ window: "evening", starts_at: "2025-09-19T10:30:00.000Z" })]),
    ]);
    expect(staleWords(JOB, "superseded", elsewhere)).toBe(
      dispatch.landing.superseded(
        "Rohit Malhotra",
        dispatch.landing.supersededWhere("Salim Khan", "Fri 19 Sep", "4:00 pm"),
      ),
    );
    expect(staleWords(JOB, "superseded", board([IMRAN]))).toBe(dispatch.landing.beingMoved("Rohit Malhotra"));
    expect(staleWords(JOB, "superseded", board([]))).toBe(
      dispatch.landing.superseded("Rohit Malhotra", dispatch.landing.supersededGone),
    );
    expect(staleWords(JOB, "not_found", null)).toBe(dispatch.landing.errors.not_found);
  });
});

describe("the board’s search", () => {
  it("keeps a technician’s row by their name, and outlines no block for it", () => {
    expect(answersTo(SALIM, "salim")).toBe(true);
    expect(answersTo(IMRAN, "salim")).toBe(false);
    expect(foundBy(board([IMRAN, SALIM]), "salim")).toBeNull();
  });

  it("finds a visit by its client’s full name or its pincode, and outlines it", () => {
    const found = foundBy(board([IMRAN, SALIM]), " malhotra ");
    expect(found?.(block())).toBe(true);
    expect(found?.(block({ client: "Aman S.", person: null }))).toBe(false);
    expect(answersTo(IMRAN, "122018")).toBe(true);
  });

  it("titles the week by its first and last days", () => {
    expect(weekOf([])).toBeUndefined();
    expect(weekOf(["2025-09-19", "2025-09-25"])).toBe("19 to 25 Sep".replaceAll(" to ", " to "));
    expect(weekOf(["2025-09-28", "2025-10-04"])).toBe("28 Sep to 4 Oct");
  });
});
