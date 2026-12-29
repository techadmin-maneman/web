// What the dispatch board reasons about a job in hand (apps/ops/src/dispatch/job.ts),
// and the days left that every queue counts (apps/ops/src/lib/due.ts). Neither had a
// test below the browser, where the board's fakes stood in.

import { describe, expect, it } from "vitest";
import type { Block, BoardRow, Unassigned } from "../../../../../apps/ops/src/api.ts";
import {
  blockSaid,
  standOf,
  blockOn,
  changeOf,
  changesTime,
  isMovable,
  movesIfCheckInCleared,
  nameOf,
  shownOf,
  whenOf,
  type BlockJob,
  type TrayJob,
} from "../../../../../apps/ops/src/dispatch/job.ts";
import { daysUntil } from "../../../../../apps/ops/src/lib/due.ts";
import { whatsappChat } from "../../../../../packages/web-kit/whatsapp.ts";
import { firstNameOf } from "../../../../../src/lib/names.ts";
import { areaWhole } from "../../../../../packages/web-kit/kept-whole.ts";

const ROHIT = {
  id: "p1",
  name: " Rohit  Malhotra",
  mobile: "+91 98100 00001",
  whatsapp_visits: true,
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

const ROW = {
  technician_id: "t1",
  name: "Imran Qureshi",
  initials: "IQ",
  zone: null,
  training_until: null,
  days: [],
} satisfies BoardRow;

const onBoard = (overrides: Partial<Block> = {}): BlockJob => ({
  kind: "block",
  block: block(overrides),
  technician: ROW,
  date: "2025-09-19",
});

const inTray = (overrides: Partial<Unassigned> = {}): TrayJob => ({
  kind: "unassigned",
  job: {
    appointment_id: "a2",
    type: "first_fit",
    one_visit: false,
    service: null,
    client: null,
    sector: "DLF 3",
    pincode: null,
    person: null,
    badge: "prepaid",
    slots: 2,
    minutes: 180,
    client_note: null,
    starts_at: "2025-09-20T10:30:00.000Z",
    asked_window: "morning",
    offered_window: "evening",
    date: "2025-09-20",
    was_technician: null,
    ...overrides,
  },
});

describe("a job’s name on the board", () => {
  it("is the client on the block, else the kind of visit and where, else the board’s word for nothing", () => {
    expect(nameOf(onBoard())).toBe("Rohit M.");
    // Drawn, an area keeps its figure with its word.
    expect(nameOf(inTray())).toBe(`First fit · ${areaWhole("DLF 3")}`);
    expect(nameOf(inTray({ type: null }))).toBe(areaWhole("DLF 3"));
    expect(nameOf(inTray({ type: null, sector: null }))).not.toBe("");
  });

  it("gives the drawer the client’s first name, and a WhatsApp chat with digits only", () => {
    expect(firstNameOf(ROHIT.name)).toBe("Rohit");
    // The drawer's link is web-kit's, as every front end's is (ADR 0076).
    expect(whatsappChat(ROHIT.mobile)).toBe("https://wa.me/919810000001");
  });
});

describe("where a job stands, and what a move changes", () => {
  it("reads a block’s day and window from the board, and a tray job’s from the window it is offered", () => {
    expect(whenOf(onBoard())).toEqual({ date: "2025-09-19", window: "morning" });
    expect(whenOf(inTray())).toEqual({ date: "2025-09-20", window: "evening" });
  });

  it("sends what the board shows, so a stale board is refused, and no technician for a tray job", () => {
    expect(shownOf(onBoard())).toEqual({ technicianId: "t1", startsAt: "2025-09-19T03:30:00.000Z" });
    expect(shownOf(inTray())).toEqual({ technicianId: null, startsAt: "2025-09-20T10:30:00.000Z" });
  });

  it("sends the switched-off technician a tray job is still on, so the move takes it from them", () => {
    const left = inTray({ was_technician: { id: "t9", name: "Ravi Kumar" } });
    expect(shownOf(left)).toEqual({ technicianId: "t9", startsAt: "2025-09-20T10:30:00.000Z" });
  });

  it("changes the time only when the day or the window does, which is what the client is told of", () => {
    expect(changesTime(onBoard(), { technician: ROW, date: "2025-09-19", window: "morning" })).toBe(false);
    expect(changesTime(onBoard(), { technician: ROW, date: "2025-09-19", window: "evening" })).toBe(true);
    expect(changesTime(onBoard(), { technician: ROW, date: "2025-09-20", window: "morning" })).toBe(true);
  });

  // A 09:00 visit whose start has passed moves to the window's next start, which the client is told of.
  it("changes the time when the start the move lands on differs, though the day and window do not", () => {
    const sameWindow = { technician: ROW, date: "2025-09-19", window: "morning" } as const;
    expect(changesTime(onBoard(), sameWindow, "2025-09-19T05:00:00.000Z")).toBe(true);
    expect(changesTime(onBoard(), sameWindow, "2025-09-19T03:30:00Z")).toBe(false);
  });

  it("moves a visit the technician has not begun, and nothing done or under way", () => {
    expect(isMovable(block({ status: "scheduled" }))).toBe(true);
    expect(isMovable(block({ status: "dispatched" }))).toBe(true);
    expect(isMovable(block({ status: "in_progress" }))).toBe(false);
    expect(isMovable(block({ status: "scheduled", begun: "arrived" }))).toBe(false);
    expect(isMovable(block({ status: "completed" }))).toBe(false);
  });

  it("moves a visit the technician has only checked in at once ops clear the check-in, and none further on", () => {
    expect(movesIfCheckInCleared(block({ status: "scheduled", begun: "arrived" }))).toBe(true);
    expect(movesIfCheckInCleared(block({ status: "dispatched", begun: "arrived" }))).toBe(true);
    expect(movesIfCheckInCleared(block({ status: "scheduled", begun: null }))).toBe(false);
    expect(movesIfCheckInCleared(block({ status: "dispatched", begun: "started" }))).toBe(false);
    expect(movesIfCheckInCleared(block({ status: "in_progress", begun: "arrived" }))).toBe(false);
  });

  it("is read out with its kind once, by its client or by what it is", () => {
    const said = (client: string | null) => {
      const visit = block({ client, person: null, type: "service", one_visit: false, sector: "Sec 65" });
      const job = { kind: "block", block: visit, technician: {} as never, date: "2026-09-22" } as const;
      return blockSaid(job, { date: job.date, at: "9:00 am", area: true, drive: null, state: "Late" }).replaceAll(
        /\u00a0/g,
        " ",
      );
    };
    expect(said("Rohit M.")).toMatch(/^Rohit M\., Tue 22 Sep.*, 9:00 am, Sec 65, Service visit, Late$/);
    expect(said(null)).toMatch(/^Service visit · Sec 65, Tue 22 Sep.*, 9:00 am, Late$/);
  });

  it("stands one way wherever it is drawn, and not done before done", () => {
    const starts_at = "2026-09-22T06:00:00Z";
    const at = Date.parse(starts_at);
    const stands = (some: Parameters<typeof block>[0], now = at + 60_000) =>
      standOf(block({ status: "scheduled", begun: null, proposal: null, starts_at, ...some }), now)?.key ?? null;
    const proposal = { date: "2026-09-23", window: "morning", starts_at: null, technician_id: null } as never;
    expect(stands({ status: "terminated", begun: "closed" })).toBe("not_done");
    expect(stands({ status: "completed" })).toBe("done");
    expect(stands({ begun: "closed" })).toBe("done");
    expect(stands({ begun: "started" })).toBe("under_way");
    expect(stands({ status: "in_progress" })).toBe("under_way");
    expect(stands({ begun: "arrived" })).toBe("arrived");
    expect(stands({ proposal })).toBe("late");
    expect(stands({ proposal }, at - 60_000)).toBe("move_asked");
    expect(stands({}, at - 60_000)).toBeNull();
  });

  it("offers a cancel while the visit is ahead and not begun, and a close by hand once its time has come", () => {
    const before = Date.parse("2025-09-19T03:00:00.000Z");
    const after = Date.parse("2025-09-19T06:00:00.000Z");
    expect(changeOf(block({ status: "scheduled" }), before)).toBe("cancel");
    expect(changeOf(block({ status: "dispatched" }), before)).toBe("cancel");
    expect(changeOf(block({ status: "scheduled", begun: "arrived" }), before)).toBeNull();
    expect(changeOf(block({ status: "in_progress" }), before)).toBeNull();
    expect(changeOf(block({ status: "scheduled" }), after)).toBe("close");
    expect(changeOf(block({ status: "in_progress", begun: "started" }), after)).toBe("close");
    expect(changeOf(block({ status: "in_progress", begun: "closed" }), after)).toBeNull();
    expect(changeOf(block({ status: "completed" }), after)).toBeNull();
    expect(changeOf(block({ status: "terminated" }), after)).toBeNull();
  });

  // A link names the visit, and the board opens its drawer from the block it finds.
  it("finds a visit’s block on a technician’s day, and nothing for a visit it does not hold", () => {
    const tuesday = block({ appointment_id: "a7" });
    const board = { technicians: [{ ...ROW, days: [{ date: "2025-09-23", blocks: [block(), tuesday] }] }] };
    expect(blockOn(board, "a7")).toEqual({
      kind: "block",
      block: tuesday,
      technician: board.technicians[0],
      date: "2025-09-23",
    });
    expect(blockOn(board, "a9")).toBeNull();
  });
});

describe("the days something has left", () => {
  // 10:30 in India on 22 September 2027, as the board's tasks are read.
  const NOW = new Date("2027-09-22T05:00:00.000Z");

  it("counts India’s days: due today is 0, tomorrow 1, and yesterday overdue by one", () => {
    expect(daysUntil("2027-09-22T12:00:00.000Z", NOW)).toBe(0);
    expect(daysUntil("2027-09-23T05:00:00.000Z", NOW)).toBe(1);
    expect(daysUntil("2027-09-21T05:00:00.000Z", NOW)).toBe(-1);
  });

  it("goes by India’s midnight, not UTC’s: 11 pm UTC on the 22nd is already the 23rd there", () => {
    expect(daysUntil("2027-09-22T23:00:00.000Z", NOW)).toBe(1);
    expect(daysUntil("2027-09-22T18:29:00.000Z", NOW)).toBe(0);
  });
});
