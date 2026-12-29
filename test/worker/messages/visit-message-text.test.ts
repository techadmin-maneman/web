// A client's messages about their visits (src/domain/messages/visit-messages.ts and the messaging consumer): what each
// says, when it is sent or skipped, the day-before reminders, and that a booking, a move and a cancel queue theirs.
// NOW is Monday 21 September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { renderMessage } from "../../../src/config/message-templates.ts";
import { remindOfTomorrow } from "../flows/timed-pass.ts";
import { composeVisitMessage, paidInApp } from "../../../src/domain/messages/visit-message-text.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import { captureLogs, fakeDependencies, fakeQueue, LOCAL_CONFIG, markDatabase, NOW } from "../basics.ts";
import {
  PERSON,
  VISIT,
  PAYMENT,
  THURSDAY_NOON,
  log,
  consent,
  visit,
  paid,
  messages,
} from "./visit-messages-fixtures.ts";

const text = async (kind: Parameters<typeof composeVisitMessage>[1]) => {
  const composed = await composeVisitMessage(env.DB, kind, VISIT, PERSON);
  return "skip" in composed ? composed : renderMessage(composed.template, composed.params);
};

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await env.DB.prepare(
    "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('t1', 't1', 'Imran Qureshi', 'IQ', 1, ?1)",
  )
    .bind(NOW.toISOString())
    .run();
  await env.DB.prepare(
    "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')",
  )
    .bind(PERSON, NOW.toISOString())
    .run();
});

describe("what a visit message says", () => {
  it("confirms a paid booking with the visit, its window, the technician, the amount and the reference", async () => {
    await consent(true);
    await visit();
    await paid();
    expect(await text("payment_receipt")).toBe(
      "Hi Rohit, you're booked.\nYour service visit is Thu 24 Sep, 12–12:30 pm, with your technician. We've received Rs. 2,000 (ref MM-2026-0841). Your receipt will be in the app shortly.",
    );
  });

  it("confirms a consultation, reminds, and tells of a move", async () => {
    await consent(true);
    await visit("consultation", "2026-09-24T03:30:00.000Z");
    expect(await text("consultation_confirmation")).toBe(
      "Hi Rohit, you're booked.\nYour free consultation is Thu 24 Sep, 9–9:30 am, at home. To change it, open the Mane Man app.",
    );
    expect(await text("visit_reminder")).toBe(
      "Hi Rohit, see you tomorrow.\nYour demo is Thu 24 Sep, 9–9:30 am, with your technician. A few questions help your technician prepare.\nNeed to move it? Open the Mane Man app.",
    );
    expect(await text("reschedule_confirmation")).toBe(
      "Hi Rohit, your booking has moved.\nYour demo is now Thu 24 Sep, 9–9:30 am, with your technician. See it in the Mane Man app.",
    );
  });

  it("confirms a consultation and fit in one visit, paid once fitted or in the app before the fit", async () => {
    await consent(true);
    await visit("first_fit", "2026-09-24T03:30:00.000Z");
    await env.DB.prepare("UPDATE appointments SET one_visit = 'booked' WHERE id = ?1").bind(VISIT).run();
    const confirmed = async (paysInApp: boolean) => {
      const composed = paidInApp(
        await composeVisitMessage(env.DB, "consultation_confirmation", VISIT, PERSON),
        paysInApp,
      );
      return "skip" in composed ? composed : renderMessage(composed.template, composed.params);
    };
    const booked = "Hi Rohit, you're booked.\nYour consultation and fit is Thu 24 Sep, 9–9:30 am, at home. ";
    expect(await confirmed(false)).toBe(
      `${booked}Choose your hair patch with your technician, and pay only once you're fitted.`,
    );
    expect(await confirmed(true)).toBe(
      `${booked}Choose your hair patch with your technician, then approve and pay in the Mane Man app before it's fitted.`,
    );
  });

  it("tells of a cancel, with the refund and where it goes", async () => {
    await consent(true);
    await visit("service", THURSDAY_NOON, "cancelled");
    await paid();
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, payment_id,
         created_at)
       VALUES ('c1', ?1, ?2, 'cancelled', 'free', ?3, 200000, ?4, ?5)`,
    )
      .bind(VISIT, PERSON, THURSDAY_NOON, PAYMENT, NOW.toISOString())
      .run();
    expect(await text("cancel_confirmation")).toBe(
      "Hi Rohit, your booking is cancelled.\nThat's your service visit on Thu 24 Sep. We've refunded Rs. 2,000 to your UPI (5 to 7 working days).",
    );
    await env.DB.prepare("UPDATE visit_changes SET refund_amount = 0").run();
    expect(await text("cancel_confirmation")).toBe(
      "Hi Rohit, your booking is cancelled.\nYour service visit on Thu 24 Sep is no longer booked.",
    );
  });

  // The cancel sheet says "Cancel inside 24 hours and the credit is gone"; the confirmation said only that the visit
  // was cancelled, as though nothing were lost.
  describe("a cancel of a visit a credit paid for", () => {
    async function cancelledOnCredit(notice: "free" | "late") {
      await consent(true);
      await visit("service", THURSDAY_NOON, "cancelled");
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, expires_at, created_at)
           VALUES ('grant-1', ?1, 'grant', 3, 'referral', 'referral-1', '2027-09-21T06:30:00.000Z', ?2)`,
        ).bind(PERSON, NOW.toISOString()),
        env.DB.prepare(
          `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
           VALUES ('redeem-1', ?1, 'redeem', -1, 'grant-1', 'appointment', ?2, ?3)`,
        ).bind(PERSON, VISIT, NOW.toISOString()),
        env.DB.prepare(
          `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, created_at)
           VALUES ('c1', ?1, ?2, 'cancelled', ?3, ?4, 0, ?5)`,
        ).bind(VISIT, PERSON, notice, THURSDAY_NOON, NOW.toISOString()),
      ]);
    }

    it("says the credit is back, when it was cancelled in time", async () => {
      await cancelledOnCredit("free");
      await env.DB.prepare(
        `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
         VALUES ('restore-1', ?1, 'restore', 1, 'grant-1', 'appointment', ?2, ?3)`,
      )
        .bind(PERSON, VISIT, NOW.toISOString())
        .run();
      expect(await text("cancel_confirmation")).toBe(
        "Hi Rohit, your booking is cancelled.\nThat's your service visit on Thu 24 Sep. Your free service visit is back.",
      );
    });

    // The notice is ops' to set, so the message does not name it (docs/decisions/0088-every-policy-in-the-console.md).
    it("says the credit is gone, when it was cancelled inside the notice", async () => {
      await cancelledOnCredit("late");
      expect(await text("cancel_confirmation")).toBe(
        "Hi Rohit, your booking is cancelled.\nThat's your service visit on Thu 24 Sep. Cancelled late, it uses its free service visit.",
      );
    });

    // Ops cancel free to the client, so a credit they could not give back was lost to its grant, not to the notice.
    it("says an expired credit cannot come back, when ops cancelled free inside the notice", async () => {
      await cancelledOnCredit("late");
      await env.DB.prepare("UPDATE visit_changes SET cancelled_by = 'ops@localhost', ops_terms = 'free'").run();
      expect(await text("visit_cancelled")).toBe(
        "Hi Rohit, your booking is cancelled.\nThat's your service visit on Thu 24 Sep. The free service visit it used has expired, so we can't return it.",
      );
    });

    it("says the credit is gone, when ops applied the client's late terms", async () => {
      await cancelledOnCredit("late");
      await env.DB.prepare("UPDATE visit_changes SET cancelled_by = 'ops@localhost', ops_terms = 'client'").run();
      expect(await text("visit_cancelled")).toBe(
        "Hi Rohit, your booking is cancelled.\nThat's your service visit on Thu 24 Sep. Cancelled late, it uses its free service visit.",
      );
    });
  });

  // A receipt or a refund is transactional, so it goes whatever the client's consent to visit messages.
  it("tells a client never asked of their visit, and after a no sends a receipt and nothing else", async () => {
    await visit();
    await paid();
    expect(await text("payment_receipt")).toContain(
      "Hi Rohit, you're booked.\nYour service visit is Thu 24 Sep, 12–12:30 pm, with your technician. We've received Rs. 2,000 (ref MM-2026-0841). Your receipt will be in the app shortly.",
    );
    expect(await text("visit_reminder")).toContain("Thu 24 Sep");
    await consent(true, "2026-09-20T06:30:00.000Z");
    await consent(false);
    expect(await text("payment_receipt")).toContain(
      "Hi Rohit, you're booked.\nYour service visit is Thu 24 Sep, 12–12:30 pm, with your technician. We've received Rs. 2,000 (ref MM-2026-0841). Your receipt will be in the app shortly.",
    );
    expect(await text("reschedule_confirmation")).toEqual({ skip: "no consent to WhatsApp about visits" });
  });

  it("tells a client never asked of a cancel with nothing to give back, and after a no only of a refund", async () => {
    await visit("service", THURSDAY_NOON, "cancelled");
    await paid();
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, payment_id,
         created_at)
       VALUES ('c1', ?1, ?2, 'cancelled', 'free', ?3, 200000, ?4, ?5)`,
    )
      .bind(VISIT, PERSON, THURSDAY_NOON, PAYMENT, NOW.toISOString())
      .run();
    expect(await text("cancel_confirmation")).toContain(
      "Hi Rohit, your booking is cancelled.\nThat's your service visit on Thu 24 Sep. We've refunded Rs. 2,000 to your UPI (5 to 7 working days).",
    );
    await env.DB.prepare("UPDATE visit_changes SET refund_amount = 0").run();
    expect(await text("cancel_confirmation")).toContain("Thu 24 Sep");
    await consent(false);
    expect(await text("cancel_confirmation")).toEqual({ skip: "no consent to WhatsApp about visits" });
    await env.DB.prepare("UPDATE visit_changes SET refund_amount = 200000").run();
    expect(await text("cancel_confirmation")).toContain("We've refunded Rs. 2,000");
  });

  it("sends no reminder or move for a visit no longer booked", async () => {
    await consent(true);
    await visit("service", THURSDAY_NOON, "cancelled");
    expect(await text("visit_reminder")).toEqual({ skip: "the visit is no longer booked" });
    expect(await text("reschedule_confirmation")).toEqual({ skip: "the visit is no longer booked" });
  });

  // The audit's gate: a 4 pm visit checked in at 11:31 would have told the client "has arrived" hours before it.
  it("tells of no arrival, and no no-show's ruling, on a check-in before the earliest check-in", async () => {
    await consent(true);
    await visit();
    // A check-in that passed, as the job event it landed as.
    const checkIn = async (id: string, at: string) =>
      env.DB.batch([
        env.DB.prepare(
          `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
             fsm_write_state, superseded, updated_at)
           VALUES (?1, ?2, ?1, 't1', 'check_in', '{}', ?3, ?3, 'written', 0, ?3)`,
        ).bind(`event-${id}`, VISIT, at),
        env.DB.prepare(
          `INSERT INTO checkins (id, appointment_id, technician_id, job_event_id, at, radius_m, passed, created_at)
           VALUES (?1, ?2, 't1', ?3, ?4, 200, 1, ?4)`,
        ).bind(id, VISIT, `event-${id}`, at),
      ]);

    // Two hours before Thursday's noon visit: an hour earlier than a technician may check in.
    await checkIn("ci-early", "2026-09-24T04:30:00.000Z");
    await env.DB.prepare(
      `INSERT INTO no_show_cases (id, checkin_id, appointment_id, wait_started_at, wait_ends_at, closed_at, decision,
         decided_at, created_at)
       VALUES ('ns-early', 'ci-early', ?1, ?2, ?3, ?3, 'waived', ?3, ?3)`,
    )
      .bind(VISIT, "2026-09-24T04:30:00.000Z", "2026-09-24T04:45:00.000Z")
      .run();
    expect(await text("arrival_notice")).toEqual({ skip: "the check-in came before the earliest check-in" });
    expect(await text("no_show_decided")).toEqual({ skip: "the check-in came before the earliest check-in" });

    // Forty-five minutes before it, in time.
    await checkIn("ci-in-time", "2026-09-24T05:45:00.000Z");
    expect(await text("arrival_notice")).not.toHaveProperty("skip");
  });
});

describe("the day-before reminders", () => {
  it("queues one for each visit tomorrow, from 6 pm in India, once", async () => {
    await visit("service", "2026-09-22T06:30:00.000Z");
    expect(await remindOfTomorrow(NOW)).toEqual([]);
    const evening = new Date("2026-09-21T12:30:00Z"); // 6 pm in India
    const queued = await remindOfTomorrow(evening);
    expect(queued).toHaveLength(1);
    expect((await messages()).results).toEqual([{ kind: "visit_reminder", subject_id: VISIT, state: "queued" }]);
    expect(await remindOfTomorrow(new Date("2026-09-21T15:00:00Z"))).toEqual([]);
  });

  it("reminds again of a visit moved to a later day after its reminder", async () => {
    await visit("service", "2026-09-22T06:30:00.000Z");
    expect(await remindOfTomorrow(new Date("2026-09-21T12:30:00Z"))).toHaveLength(1);
    await env.DB.prepare("UPDATE appointments SET window_start = ?1").bind(THURSDAY_NOON).run();
    expect(await remindOfTomorrow(new Date("2026-09-22T12:30:00Z"))).toEqual([]);
    expect(await remindOfTomorrow(new Date("2026-09-23T12:30:00Z"))).toHaveLength(1);
    expect(await remindOfTomorrow(new Date("2026-09-23T15:00:00Z"))).toEqual([]);
  });

  it("does not remind twice of a visit moved within tomorrow", async () => {
    await visit("service", "2026-09-22T06:30:00.000Z");
    expect(await remindOfTomorrow(new Date("2026-09-21T12:30:00Z"))).toHaveLength(1);
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-22T03:30:00.000Z'").run();
    expect(await remindOfTomorrow(new Date("2026-09-21T13:00:00Z"))).toEqual([]);
  });

  it("leaves out a visit the day after tomorrow, and one no longer booked", async () => {
    await visit("service", "2026-09-23T06:30:00.000Z");
    expect(await remindOfTomorrow(new Date("2026-09-21T12:30:00Z"))).toEqual([]);
    await env.DB.prepare(
      "UPDATE appointments SET window_start = '2026-09-22T06:30:00.000Z', status = 'cancelled'",
    ).run();
    expect(await remindOfTomorrow(new Date("2026-09-21T12:30:00Z"))).toEqual([]);
  });

  // 6 pm is a console setting (docs/decisions/0088-every-policy-in-the-console.md).
  it("goes from the hour ops set, not before it", async () => {
    await visit("service", "2026-09-22T06:30:00.000Z");
    expect(await remindOfTomorrow(new Date("2026-09-21T12:30:00Z"), 20)).toEqual([]); // 6 pm
    expect(await remindOfTomorrow(new Date("2026-09-21T14:30:00Z"), 20)).toHaveLength(1); // 8 pm
  });

  it("goes from a morning hour, which has one figure before the colon", async () => {
    await visit("service", "2026-09-22T06:30:00.000Z");
    expect(await remindOfTomorrow(new Date("2026-09-21T02:00:00Z"), 8)).toEqual([]); // 7:30 am
    expect(await remindOfTomorrow(new Date("2026-09-21T03:00:00Z"), 8)).toHaveLength(1); // 8:30 am
  });

  it("is sent by the cron at the hour set in the console", async () => {
    await visit("service", "2026-09-22T06:30:00.000Z");
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('reminder_hour', '20', 'ops', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    const run = (at: string) =>
      runCronJobs(
        CRON_JOBS.filter((job) => job.name === "visit_reminders"),
        {
          env: { ...env, MESSAGE_QUEUE: fakeQueue() },
          deps: fakeDependencies({ now: () => new Date(at) }),
          config: LOCAL_CONFIG,
          log,
        },
      );
    await run("2026-09-21T12:30:00Z"); // 6 pm
    expect((await messages()).results).toEqual([]);
    await run("2026-09-21T14:30:00Z"); // 8 pm
    expect((await messages()).results).toHaveLength(1);
  });
});
