// Who each start of a flow takes, and who it must leave out, by the records alone (src/domain/flows/event-records.ts).
// What is done with them is in ./made-flows.test.ts. Everyone is made up. NOW is Monday 21 September 2026, 6 pm in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { startsFrom } from "../../../src/domain/flows/event-starts.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createLogger } from "../../../src/log.ts";
import type { StartEvent } from "../../../src/policy/flow-starts.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { markDatabase } from "../basics.ts";
import {
  aCheckin,
  aCustomOrder,
  aHold,
  aNoShow,
  aPayment,
  aPerson,
  aRefund,
  aTechnician,
  aVisit,
} from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { FIGURES } from "./timed-pass.ts";

const NOW = new Date("2026-09-21T12:30:00.000Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const JUST_NOW = ago(5);
const LONG_AGO = ago(60 * 24 * 40);
const TECHNICIAN = "t1";
/** An hour's look, and the longer one that also finds what comes with a day. */
const HOUR = 60;
const TWO_DAYS = 48 * 60;

/** Those `event` starts a flow for, as "person: what it is about", and what keeps each one start. */
async function startsOf(event: StartEvent, minutes = HOUR) {
  const pass = passOf({ db: env.DB, now: NOW, log: createLogger(), hours: 18, figures: FIGURES });
  const read = await startsFrom({ starts: [{ event, often: "every_time" }], only_for: [] }, pass, {
    from: new Date(ago(minutes)),
    hourly: minutes > HOUR,
  });
  const { results } = await env.DB.prepare(read?.sql ?? "")
    .bind("made", 1, null, null, ...(read?.values ?? []))
    .all<{ person_id: string; subject_id: string; counted_from: string }>();
  return results.map((row) => ({ who: `${row.person_id}: ${row.subject_id}`, counted_from: row.counted_from }));
}
const takes = async (event: StartEvent, minutes?: number) =>
  (await startsOf(event, minutes)).map(({ who }) => who).sort();

/** A visit named by its own ID, its person's too unless given: one on the books for long, and in nobody's hands. */
const visit = (id: string, row: RowOf<"appointments"> = {}) =>
  aVisit({ id, person_id: "asha", first_seen_at: LONG_AGO, synced_at: LONG_AGO, ...row });
const atDoor = (id: string) => ({ id, technicianId: TECHNICIAN });

const message = (id: string, kind: string, row: RowOf<"outbound_messages"> = {}) =>
  writeRow(
    "outbound_messages",
    {
      id,
      kind,
      person_id: "asha",
      subject_kind: "person",
      subject_id: "asha",
      state: "queued",
      queued_at: JUST_NOW,
      created_at: JUST_NOW,
    },
    row,
  );

beforeEach(async () => {
  await markDatabase();
  for (const id of ["asha", "bina", "chetan"]) await aPerson({ id });
  await aTechnician({ id: TECHNICIAN });
  await writeRow(
    "flows",
    { id: "made", name: "Made", position: 90, is_on: 1, locked: 0, step_locks: "{}" },
    { begins_at: ago(60 * 24 * 60), made_at: ago(60 * 24 * 60) },
  );
  await writeRow(
    "flow_versions",
    { flow_id: "made", version: 1, definition: "{}", engine: ENGINE },
    { live_at: ago(60 * 24 * 60) },
  );
});

describe("a start told by its message alone", () => {
  it.each<[StartEvent, string[]]>([
    ["tryon_done", ["tryon_result"]],
    ["area_opened", ["launch_alert"]],
    ["booking_given_back", ["booking_refunded"]],
    ["site_booking_answered", ["consultation_exists", "book_in_app", "address_on_account", "address_not_served"]],
  ])("%s takes who was sent it, and not whom a flow sent it", async (event, kinds) => {
    await writeRow(
      "flow_runs",
      { id: "run", flow_id: "made", version: 1, person_id: "bina", subject_kind: "lead", subject_id: "l", event: "x" },
      { counted_from: LONG_AGO, moment_at: LONG_AGO, started_at: LONG_AGO },
    );
    for (const kind of kinds) {
      await message(`to-${kind}`, kind);
      await message(`by-flow-${kind}`, kind, { person_id: "bina", flow_run_id: "run", flow_step: kind });
    }
    await message("another", "own_patch_care", { person_id: "chetan" });
    expect(await takes(event)).toEqual(kinds.map((kind) => `asha: to-${kind}`).sort());
  });
});

describe("a start before a visit", () => {
  it("takes who asked for a pincode we do not serve, and not whom staff put down by city", async () => {
    const entry = { launch_alert: 0, contact_consent_at: JUST_NOW, created_at: JUST_NOW };
    await writeRow("waitlist_entries", { id: "w1", person_id: "asha", pincode: "302001", ...entry }, {});
    await writeRow("waitlist_entries", { id: "w2", person_id: "bina", city: "Jaipur", ...entry }, {});
    expect(await takes("area_not_served")).toEqual(["asha: w1"]);
  });

  it("takes who booked, and not whose visit takes the place of another, was booked before or was removed", async () => {
    const booked = { first_seen_at: JUST_NOW };
    await visit("new", booked);
    await visit("changed", { ...booked, person_id: "bina" });
    await visit("removed", { ...booked, person_id: "chetan", deleted_at: JUST_NOW });
    await visit("before", { person_id: "chetan", window_start: "2026-10-01T05:00:00.000Z" });
    const hold = { technician_id: TECHNICIAN, state: "booked" } as const;
    await aHold({ ...hold, person_id: "asha", appointment_id: "new" });
    await aHold({
      ...hold,
      person_id: "bina",
      appointment_id: "changed",
      move_kind: "replace",
      date: "2026-09-25",
    });
    expect(await takes("visit_booked")).toEqual(["asha: new"]);
  });

  it("takes whose visit moved to another time, by the client or by ops, about the visit as it now is", async () => {
    const THEN = "2026-09-24T05:00:00.000Z";
    for (const [id, person_id] of [
      ["moved", "asha"],
      ["old", "bina"],
      ["new", "bina"],
      ["cancelled", "chetan"],
      ["by-ops", "asha"],
      ["other-hands", "bina"],
      ["refused", "chetan"],
    ] as const) {
      await visit(id, { person_id });
    }
    await aHold({ id: "h", person_id: "bina", technician_id: TECHNICIAN, appointment_id: "new", state: "booked" });
    const change = (id: string, person_id: string, kind: "moved" | "replaced" | "cancelled", hold_id: string | null) =>
      writeRow(
        "visit_changes",
        { id, appointment_id: id, person_id, kind, notice: "free", was_start: THEN, created_at: JUST_NOW, hold_id },
        {},
      );
    await change("moved", "asha", "moved", null);
    await change("old", "bina", "replaced", "h");
    await change("cancelled", "chetan", "cancelled", null);
    const byOps = (id: string, row: RowOf<"dispatch_moves">) =>
      writeRow(
        "dispatch_moves",
        {
          id,
          appointment_id: id,
          was_start: THEN,
          now_start: "2026-09-25T05:00:00.000Z",
          reason: "client_asked",
          actor: "ops@localhost",
          write_state: "written",
          created_at: JUST_NOW,
          updated_at: JUST_NOW,
        },
        row,
      );
    await byOps("by-ops", {});
    await byOps("other-hands", { now_start: THEN });
    await byOps("refused", { write_state: "rejected" });
    expect(await takes("visit_moved")).toEqual(["asha: by-ops", "asha: moved", "bina: new"]);
  });

  it("takes whom another time is proposed to", async () => {
    await visit("asked");
    await visit("not-asked", { person_id: "bina" });
    await writeRow(
      "move_proposals",
      {
        id: "m",
        appointment_id: "asked",
        technician_id: TECHNICIAN,
        date: "2026-09-25",
        window_label: "morning",
        reason: "client_asked",
        proposed_by: "ops@localhost",
        expected_start: "2026-09-22T05:00:00.000Z",
        created_at: JUST_NOW,
        expires_at: "2026-09-22T05:00:00.000Z",
      },
      {},
    );
    expect(await takes("move_proposed")).toEqual(["asha: asked"]);
  });
});

describe("a start on the day of a visit", () => {
  it.each<[StartEvent, "on_the_way" | "at_gate" | "running_late"]>([
    ["technician_on_the_way", "on_the_way"],
    ["technician_at_gate", "at_gate"],
    ["technician_running_late", "running_late"],
  ])("%s takes whom the technician said it of, but for word that came too late", async (event, preset) => {
    const word = async (id: string, person_id: string, said: typeof preset) => {
      await visit(id, { person_id });
      await writeRow(
        "technician_updates",
        { id, appointment_id: id, technician_id: TECHNICIAN, written_at: JUST_NOW, created_at: JUST_NOW, preset: said },
        {},
      );
    };
    await word("said", "asha", preset);
    await word("late", "bina", preset);
    await word("another", "chetan", preset === "at_gate" ? "on_the_way" : "at_gate");
    const about = { subject_kind: "technician_update" };
    await message("m-said", "visit_update", { ...about, subject_id: "said" });
    await message("m-late", "visit_update", { ...about, subject_id: "late", state: "skipped", queued_at: null });
    expect(await takes(event)).toEqual(["asha: said"]);
  });

  it("takes at whose door the technician checked in, and not where the check-in did not pass", async () => {
    await visit("here");
    await visit("elsewhere", { person_id: "bina" });
    await aCheckin(atDoor("here"), { created_at: JUST_NOW });
    await aCheckin(atDoor("elsewhere"), { created_at: JUST_NOW, passed: 0 });
    expect(await takes("technician_arrived")).toEqual(["asha: here"]);
  });

  it("takes who was not home as it is recorded, as it is ruled on, and as what they disputed is", async () => {
    await visit("out");
    await visit("ruled", { person_id: "bina" });
    await visit("disputed", { person_id: "chetan" });
    await aNoShow(atDoor("out"), { created_at: JUST_NOW });
    await aNoShow(atDoor("ruled"), { created_at: LONG_AGO, decision: "charged", decided_at: JUST_NOW });
    await aNoShow(atDoor("disputed"), { id: "case", created_at: LONG_AGO, decision: "charged", decided_at: LONG_AGO });
    const dispute = { id: "q", case_id: "case", person_id: "chetan", created_at: LONG_AGO };
    await writeRow("no_show_disputes", dispute, {});
    expect(await takes("client_not_home")).toEqual(["asha: out"]);
    expect(await takes("no_show_ruled")).toEqual(["bina: ruled"]);
    expect(await takes("dispute_ruled")).toEqual([]);
    await env.DB.prepare("UPDATE no_show_disputes SET ruling = 'upheld', ruled_at = ?1").bind(JUST_NOW).run();
    expect(await takes("dispute_ruled")).toEqual(["chetan: disputed"]);
  });

  const CLOSED = { status: "completed", synced_at: JUST_NOW } as const;
  const outcome = (id: string, said: "done" | "partial" | "no_show") =>
    writeRow("visit_outcomes", { id, appointment_id: id, outcome: said, updated_at: JUST_NOW }, {});

  it("takes whose visit was done, by what it was", async () => {
    await visit("demo", { ...CLOSED, type: "consultation" });
    await visit("fit", { ...CLOSED, type: "first_fit" });
    await visit("again", { ...CLOSED, type: "replacement" });
    await visit("service", CLOSED);
    await visit("own", { ...CLOSED, tier: "own_patch" });
    expect(await takes("demo_done")).toEqual(["asha: demo"]);
    expect(await takes("fit_done")).toEqual(["asha: again", "asha: fit"]);
    expect(await takes("service_done")).toEqual(["asha: own", "asha: service"]);
    expect(await takes("own_patch_service_done")).toEqual(["asha: own"]);
  });

  it("takes nobody by a visit that is on, was not finished, or found nobody home", async () => {
    await visit("finished", CLOSED);
    await outcome("finished", "done");
    await visit("half", { ...CLOSED, person_id: "bina" });
    await outcome("half", "partial");
    await visit("nobody", { ...CLOSED, person_id: "chetan" });
    await outcome("nobody", "no_show");
    await visit("on", { person_id: "chetan", status: "in_progress", synced_at: JUST_NOW });
    expect(await takes("service_done")).toEqual(["asha: finished"]);
  });

  it("takes a demo with its fit once its close has said which it was", async () => {
    await visit("not-said", { ...CLOSED, type: "first_fit", one_visit: "booked" });
    await visit("fitted", { ...CLOSED, person_id: "bina", type: "first_fit", one_visit: "fitted" });
    await visit("declined", { ...CLOSED, person_id: "chetan", type: "consultation", one_visit: "declined" });
    expect(await takes("fit_done")).toEqual(["bina: fitted"]);
    expect(await takes("demo_done")).toEqual(["chetan: declined"]);
  });
});

describe("a start by money", () => {
  it("takes who was sent a link to pay by", async () => {
    await writeRow(
      "pay_links",
      {
        id: "link",
        person_id: "asha",
        subject_kind: "custom_order",
        subject_id: "o",
        url: "https://rzp.io/i/test",
        amount: 100_000,
        what: "A patch",
        open_until: "2026-09-28T00:00:00.000Z",
        made_at: JUST_NOW,
      },
      {},
    );
    expect(await takes("payment_asked")).toEqual(["asha: link"]);
  });

  it("takes who paid, by the later of when it was taken and when we heard, and not what paid for a booking", async () => {
    const paid = (id: string, row: RowOf<"payments">) =>
      aPayment({ id, person_id: "asha", created_at: JUST_NOW, captured_at: JUST_NOW, ...row });
    await paid("heard-late", { captured_at: LONG_AGO });
    await paid("taken-late", { created_at: LONG_AGO });
    await paid("before", { created_at: LONG_AGO, captured_at: LONG_AGO });
    await paid("not-taken", { status: "authorized", captured_at: null });
    await paid("booking", { person_id: "bina", razorpay_order_id: "order_1" });
    await paid("on-link", { person_id: "chetan", amount: 50_000 });
    await paid("not-the-link", { person_id: "chetan", amount: 70_000 });
    const hold = { technician_id: TECHNICIAN, amount: 50_000 };
    await aHold({ ...hold, person_id: "bina", razorpay_order_id: "order_1" });
    await aHold({ ...hold, person_id: "chetan", pay_by_link: 1, date: "2026-09-25" });
    expect(await takes("payment_made")).toEqual(["asha: heard-late", "asha: taken-late", "chetan: not-the-link"]);
  });

  it("takes who has nothing to pay", async () => {
    await visit("free", { nothing_owed_at: JUST_NOW });
    await visit("owed", { person_id: "bina" });
    expect(await takes("nothing_to_pay")).toEqual(["asha: free"]);
  });

  it("takes who was paid back once, by Razorpay or by hand, and not by a refund that failed", async () => {
    const back = async (person_id: string, id: string, row: RowOf<"refunds">) => {
      const payment = await aPayment({ person_id, created_at: LONG_AGO, captured_at: LONG_AGO });
      await aRefund({ id, payment_id: payment.id ?? "", created_at: JUST_NOW, ...row });
    };
    // Asked for long before Razorpay says it was made, which is when it is.
    await back("asha", "sent", { status: "processed", processed_at: JUST_NOW, created_at: LONG_AGO });
    await back("asha", "asked-for", { status: "created" });
    await back("bina", "failed", { status: "failed" });
    // Dated today, as the day the money left, and typed in just now: one start, not two.
    await back("chetan", "by-hand", { razorpay_refund_id: "manual:1", created_at: ago(20) });
    await aCustomOrder({ person_id: "chetan", razorpay_refund_id: "manual:1", refunded_at: JUST_NOW });
    // Dated before, and typed in just now.
    await back("bina", "by-hand-late", { razorpay_refund_id: "manual:2", created_at: LONG_AGO });
    await aCustomOrder({ person_id: "bina", razorpay_refund_id: "manual:2", refunded_at: JUST_NOW });
    expect(await takes("refund_made")).toEqual(["asha: sent", "bina: by-hand-late", "chetan: by-hand"]);
  });
});

describe("a start by a friend", () => {
  const referral = async (row: RowOf<"referral_attributions">) => {
    await writeRow(
      "referral_codes",
      { code: "ASHA1", person_id: "asha", created_at: AT_FIRST, updated_at: AT_FIRST },
      {},
    );
    await visit("friends-fit", { person_id: "bina", type: "first_fit", status: "completed" });
    await writeRow(
      "referral_attributions",
      {
        id: "r",
        code: "ASHA1",
        referred_person_id: "bina",
        first_touch_at: AT_FIRST,
        via: "consultation",
        first_fit_appointment_id: "friends-fit",
        granted_at: ["granted", "approved"].includes(row.grant_state ?? "") ? JUST_NOW : null,
        created_at: AT_FIRST,
        updated_at: JUST_NOW,
      },
      row,
    );
  };
  const AT_FIRST = ago(60 * 24 * 20);

  it.each(["granted", "approved"] as const)(
    "takes both sides of a referral %s, each about their own",
    async (state) => {
      await referral({ grant_state: state });
      const both = [
        { who: "asha: r", counted_from: JUST_NOW },
        { who: "bina: friends-fit", counted_from: JUST_NOW },
      ];
      expect(await startsOf("friend_fitted")).toEqual(expect.arrayContaining(both));
      // Its row written again starts nobody twice: it still counts from when it was granted.
      await env.DB.prepare("UPDATE referral_attributions SET updated_at = ?1").bind(ago(1)).run();
      expect(await startsOf("friend_fitted")).toEqual(expect.arrayContaining(both));
      expect(await startsOf("friend_fitted")).toHaveLength(2);
    },
  );

  it.each([
    ["long ago", ago(60 * 24 * 10)],
    ["before its time was kept", null],
  ])("takes neither side of a referral granted %s, though its row was just written", async (_, granted_at) => {
    await referral({ grant_state: "granted", granted_at });
    expect(await takes("friend_fitted")).toEqual([]);
  });

  it.each(["pending", "held", "rejected", "expired", "clawed_back"] as const)(
    "takes neither side of a referral %s",
    async (state) => {
      await referral({ grant_state: state });
      expect(await takes("friend_fitted")).toEqual([]);
    },
  );

  it("takes both sides as a referral is ruled on, and whoever referred alone where nobody was fitted", async () => {
    await referral({ grant_state: "held" });
    expect(await takes("referral_ruled")).toEqual([]);
    await env.DB.prepare("UPDATE referral_attributions SET grant_state = 'rejected', reviewed_at = ?1")
      .bind(JUST_NOW)
      .run();
    expect(await takes("referral_ruled")).toEqual(["asha: r", "bina: friends-fit"]);
    await env.DB.prepare("UPDATE referral_attributions SET first_fit_appointment_id = NULL").run();
    expect(await takes("referral_ruled")).toEqual(["asha: r"]);
  });

  it("takes a partner's friend once fitted, and not one still to be", async () => {
    await writeRow(
      "referral_channels",
      { id: "salon", name: "A Salon", code: "SALON", friend_visits: 2, valid_days: 365, commission: 0 },
      { created_by: "ops@localhost", created_at: AT_FIRST },
    );
    const friend = async (person: string, row: RowOf<"channel_attributions">) => {
      await visit(`fit-${person}`, { person_id: person, type: "first_fit" });
      await writeRow(
        "channel_attributions",
        {
          id: person,
          channel_id: "salon",
          referred_person_id: person,
          first_touch_at: AT_FIRST,
          via: "consultation",
          first_fit_appointment_id: `fit-${person}`,
          created_at: AT_FIRST,
          updated_at: JUST_NOW,
        },
        row,
      );
    };
    await friend("bina", { grant_state: "granted", granted_at: JUST_NOW });
    await friend("chetan", { grant_state: "clawed_back", granted_at: JUST_NOW, clawed_back_at: JUST_NOW });
    expect(await takes("friend_fitted")).toEqual(["bina: fit-bina"]);
  });
});

describe("a start by what they wear", () => {
  it("takes who first tells us of a patch of their own, and not one put right or one who wears none", async () => {
    const wears = (id: string, person_id: string, kind: "mono" | "silk" | "none", row: RowOf<"current_patches"> = {}) =>
      writeRow("current_patches", { id, person_id, kind, recorded_at: JUST_NOW }, row);
    const before = { recorded_at: LONG_AGO, replaced_at: JUST_NOW };
    await wears("none-before", "asha", "none", before);
    await wears("first", "asha", "mono");
    await wears("mono-before", "bina", "mono", before);
    await wears("put-right", "bina", "silk");
    await wears("none", "chetan", "none");
    expect(await takes("own_patch_marked")).toEqual(["asha: first"]);
  });

  it("takes each client of a recalled batch once, however many of its pieces they wear", async () => {
    await writeRow(
      "consumables",
      { code: "hs", name: "A patch", unit: "piece", unit_cost: 1, created_at: LONG_AGO, updated_at: LONG_AGO },
      {},
    );
    await writeRow("stock_lots", { id: "lot", consumable_code: "hs", lot_code: "B", received_at: LONG_AGO }, {});
    const recall = { number: 1, lot_id: "lot", reason: "Shedding", raised_by: "ops@localhost" };
    await writeRow("recalls", { id: "recall", ...recall, raised_at: JUST_NOW }, {});
    for (const [id, person_id] of [
      ["a1", "asha"],
      ["a2", "asha"],
      ["b1", "bina"],
      ["not-recalled", "chetan"],
    ] as const) {
      await writeRow("pieces", { id, fsm_id: id, person_id, piece_code: id, synced_at: LONG_AGO }, {});
      if (person_id !== "chetan") await writeRow("recall_pieces", { recall_id: "recall", piece_id: id }, {});
    }
    expect(await takes("batch_recalled")).toEqual(["asha: a1", "bina: b1"]);
  });
});

describe("a start that comes with a day", () => {
  it("takes whose service comes due from its reminder's day, at the hour, and nobody who has booked", async () => {
    // Every 14 days and told 7 before: a visit on the 14th comes due on the 28th, so it starts today at six.
    const fitted = async (person: string, start: string, row: RowOf<"appointments"> = {}) => {
      await env.DB.prepare("UPDATE people SET service_every_days = 14 WHERE id = ?1").bind(person).run();
      await visit(`last-${person}`, { person_id: person, window_start: start, status: "completed", ...row });
    };
    await aPerson({ id: "dev" });
    await aPerson({ id: "esha" });
    await fitted("asha", "2026-09-14T05:00:00.000Z");
    await fitted("bina", "2026-09-15T05:00:00.000Z");
    await fitted("chetan", "2026-09-14T07:00:00.000Z");
    await visit("next", { person_id: "chetan", window_start: "2026-09-28T05:00:00.000Z" });
    await fitted("dev", "2026-09-14T09:00:00.000Z", { type: "consultation" });
    // Its day came four days ago, before this look.
    await fitted("esha", "2026-09-10T05:00:00.000Z");
    expect(await takes("service_due", TWO_DAYS)).toEqual(["asha: last-asha"]);
  });

  /** Ops changed a figure half an hour ago, from what it was. */
  const changed = (setting: string, was: object) =>
    writeRow(
      "audit_log",
      {
        at: ago(30),
        surface: "ops",
        actor_kind: "staff",
        actor: "ops@maneman.in",
        action: "setting.change",
      },
      { subject_kind: "setting", subject_id: setting, detail: JSON.stringify({ from: JSON.stringify(was) }) },
    );

  it("takes whose service the days before, once raised, say came due earlier, as they are raised", async () => {
    for (const [person, start] of [
      // By 7 days before their day came four days ago, by 2 it comes tomorrow.
      ["asha", "2026-09-10T05:00:00.000Z"],
      // By 2 days before it had come already, four days ago.
      ["bina", "2026-09-05T05:00:00.000Z"],
    ] as const) {
      await env.DB.prepare("UPDATE people SET service_every_days = 14 WHERE id = ?1").bind(person).run();
      await visit(`last-${person}`, { person_id: person, window_start: start, status: "completed" });
    }
    expect(await takes("service_due", TWO_DAYS)).toEqual([]);
    await changed("booking_days", { reminder_before_due: 2 });
    expect(await takes("service_due", TWO_DAYS)).toEqual(["asha: last-asha"]);
  });

  it("takes whose free visits the days ahead, once raised, say were ending earlier, as they are raised", async () => {
    for (const [person, expires_at] of [
      ["asha", "2026-10-17T06:00:00.000Z"],
      ["bina", "2026-09-27T06:00:00.000Z"],
    ] as const)
      await writeRow(
        "credit_ledger",
        {
          id: person,
          person_id: person,
          kind: "grant",
          visits: 2,
          source_kind: "ops",
          source_id: person,
          created_at: LONG_AGO,
        },
        { expires_at },
      );
    expect(await takes("credits_ending", TWO_DAYS)).toEqual([]);
    await changed("credit_reminder_days", { first: 10 });
    expect(await takes("credits_ending", TWO_DAYS)).toEqual(["asha: asha"]);
  });

  it("takes whose free visits end thirty days on, once for those that end together, and none already spent", async () => {
    const grant = (id: string, person_id: string, expires_at: string) =>
      writeRow(
        "credit_ledger",
        { id, person_id, kind: "grant", visits: 2, source_kind: "ops", source_id: id, created_at: LONG_AGO },
        { expires_at },
      );
    const TOGETHER = "2026-10-21T06:00:00.000Z";
    await aPerson({ id: "dev" });
    await grant("a1", "asha", TOGETHER);
    await grant("a2", "asha", TOGETHER);
    await grant("tomorrow", "bina", "2026-10-22T06:00:00.000Z");
    await grant("spent", "chetan", TOGETHER);
    await grant("told-before", "dev", "2026-10-17T06:00:00.000Z");
    const spends = (id: string, person_id: string, grant_id: string) =>
      writeRow(
        "credit_ledger",
        { id, person_id, kind: "redeem", visits: -2, source_kind: "ops", source_id: id, created_at: LONG_AGO },
        { grant_id },
      );
    await spends("s1", "chetan", "spent");
    // Spending the first of two leaves the start named as it was.
    expect(await takes("credits_ending", TWO_DAYS)).toEqual(["asha: a1"]);
    await spends("s2", "asha", "a1");
    expect(await takes("credits_ending", TWO_DAYS)).toEqual(["asha: a1"]);
    // Nor does one given later that ends with them name it anew, once it is in the flow.
    await writeRow(
      "flow_runs",
      { id: "run", flow_id: "made", version: 1, person_id: "asha", subject_kind: "credit_ledger", subject_id: "a1" },
      { event: "credits_ending", counted_from: TOGETHER, moment_at: LONG_AGO, started_at: LONG_AGO },
    );
    await grant("a0", "asha", TOGETHER);
    expect(await takes("credits_ending", TWO_DAYS)).toEqual([]);
  });
});
