// The milestones PostHog hears of from our own records (src/domain/attribution/usage-events.ts): each written beside the
// write that brings it about, once, and kept as skipped, with why, for a client PostHog must hear nothing of
// (docs/posthog/DESIGN.md). NOW is Monday 21 September 2026, 12 noon in India. Nothing here is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { reportProblem } from "../../../src/domain/care/app-reports.ts";
import { recordRefund } from "../../../src/domain/money/payments.ts";
import { raiseDispute } from "../../../src/domain/no-shows/no-show-disputes.ts";
import { openNoShowCase } from "../../../src/domain/no-shows/no-shows.ts";
import { visitUpkeep } from "../../../src/domain/visits/visit-upkeep.ts";
import { aCheckin, aNoShow, aPayment, aPaymentLink, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const AT = NOW.toISOString();
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

interface Milestone {
  event: string;
  subject_id: string;
  person_id: string;
  state: string;
  error: string | null;
  by_link: number | null;
}

const milestones = async (event?: string) =>
  (
    await env.DB.prepare(
      `SELECT event, subject_id, person_id, state, error, by_link FROM usage_events
       WHERE ?1 IS NULL OR event = ?1 ORDER BY occurred_at, event`,
    )
      .bind(event ?? null)
      .all<Milestone>()
  ).results;

async function client(mobile: string): Promise<string> {
  const { id = "" } = await aPerson({ mobile_e164: mobile });
  return id;
}

const upkeep = (personId: string) => env.DB.batch(visitUpkeep(env.DB, { people: [personId] }, AT));

beforeEach(async () => {
  await markDatabase();
});

describe("a client's milestones", () => {
  it("records a consultation booked once, beside the booking's write", async () => {
    const personId = await client("+919810000101");
    const { id: visit } = await aVisit({ person_id: personId, type: "consultation", first_seen_at: daysAgo(1) });
    await upkeep(personId);

    expect(await milestones()).toEqual([
      {
        event: "consultation_booked",
        subject_id: visit,
        person_id: personId,
        state: "pending",
        error: null,
        by_link: null,
      },
    ]);
  });

  it("records the first fit booked and done", async () => {
    const personId = await client("+919810000102");
    const { id: first } = await aVisit({
      person_id: personId,
      type: "first_fit",
      status: "completed",
      window_start: daysAgo(2),
      first_seen_at: daysAgo(7),
    });
    // A second fit, booked since, is not the first.
    await aVisit({ person_id: personId, type: "first_fit", window_start: daysAgo(-3), first_seen_at: daysAgo(1) });

    expect(await milestones("fit_booked")).toMatchObject([{ subject_id: first, state: "pending" }]);
    expect(await milestones("fit_done")).toMatchObject([{ subject_id: first, state: "pending" }]);
  });

  it("says whether a payment came through a payment link", async () => {
    const personId = await client("+919810000103");
    const { id: fit = "" } = await aVisit({
      person_id: personId,
      type: "first_fit",
      status: "completed",
      window_start: daysAgo(2),
      first_seen_at: daysAgo(7),
    });
    await aPaymentLink({ appointment_id: fit, razorpay_link_id: "plink_usage" });
    await aPayment({ person_id: personId, appointment_id: fit, captured_at: daysAgo(2) });
    const { id: service = "" } = await aVisit({ person_id: personId, status: "completed", window_start: daysAgo(1) });
    await aPayment({ person_id: personId, appointment_id: service, captured_at: daysAgo(1) });
    await upkeep(personId);

    expect(await milestones("first_fit_paid")).toMatchObject([{ by_link: 1 }]);
    expect(await milestones("service_paid")).toMatchObject([{ by_link: 0 }]);
  });

  it("records a refund once Razorpay says it was processed", async () => {
    const personId = await client("+919810000104");
    await aPayment({ person_id: personId, razorpay_payment_id: "pay_usage", captured_at: daysAgo(3) });
    const refund = (status: string) =>
      recordRefund(
        env.DB,
        { id: "rfnd_usage", payment_id: "pay_usage", amount: 100_000, status, created_at: 1_790_000_000 },
        NOW,
      );

    await refund("created");
    expect(await milestones("refunded")).toEqual([]);
    await refund("processed");
    await refund("processed");
    expect(await milestones("refunded")).toMatchObject([{ person_id: personId, state: "pending" }]);
  });

  it("records an issue raised in the app and a no-show disputed", async () => {
    const mobile = "+919810000105";
    const personId = await client(mobile);
    const reported = await reportProblem(env.DB, {
      personId,
      mobileE164: mobile,
      category: "other",
      visitId: null,
      text: "The clip feels loose.",
      at: NOW,
      guaranteeDays: 14,
    });
    const { id: technicianId = "" } = await aTechnician();
    const { id: visit = "" } = await aVisit({
      person_id: personId,
      technician_id: technicianId,
      window_start: daysAgo(2),
    });
    const { id: noShow = "" } = await aNoShow(
      { id: visit, technicianId },
      { decision: "charged", charge: "late_fee", kept_amount: 400_000, refund_amount: 2_600_000 },
    );
    const raised = await raiseDispute(env.DB, {
      personId,
      appointmentId: visit,
      reason: "I was home all morning.",
      now: NOW,
      audit: (id) => ({
        surface: "client",
        actor: { kind: "client", id: personId },
        action: "no_show.dispute",
        subject: { kind: "no_show_dispute", id },
        requestId: null,
      }),
    });

    expect(raised.kind).toBe("raised");
    expect((await milestones("issue_raised")).map(({ subject_id }) => subject_id).sort()).toEqual(
      [reported?.id, noShow].sort(),
    );
  });

  it("records a missed visit once its no-show is closed", async () => {
    const personId = await client("+919810000106");
    const { id: technicianId = "" } = await aTechnician();
    const { id: visit = "" } = await aVisit({ person_id: personId, technician_id: technicianId, window_start: AT });
    const { id: checkIn = "" } = await aCheckin({ id: visit, technicianId });
    expect(await milestones("visit_missed")).toEqual([]);

    await openNoShowCase(env.DB, {
      appointmentId: visit,
      checkIn: { id: checkIn, at: NOW, receivedAt: NOW, distanceM: 20, radiusM: 200 },
      waitStartsAt: NOW,
      waitEndsAt: NOW,
      now: NOW,
    });

    expect(await milestones("visit_missed")).toMatchObject([{ subject_id: visit, person_id: personId }]);
  });
});

/** Each client PostHog hears nothing of, as their record is made so, and the reason their milestones say. */
const NOT_SENT: readonly (readonly [string, string, (personId: string) => Promise<unknown>])[] = [
  [
    "a test record",
    "test_record",
    (id) => env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(id).run(),
  ],
  [
    "a client who stopped sharing",
    "sharing_stopped",
    (id) =>
      env.DB.prepare(
        `INSERT INTO person_attribution (person_id, sharing_stopped_at, sharing_stopped_by, updated_at)
         VALUES (?1, ?2, 'care@localhost', ?2)`,
      )
        .bind(id, AT)
        .run(),
  ],
  [
    "a client who turned measurement off",
    "not_measured",
    (id) => recordUsageChoice(env.DB, { personId: id, measured: false, source: "app_profile", at: NOW }).run(),
  ],
];

it.each(NOT_SENT)("writes %s's milestones as skipped", async (_who, why, made) => {
  const personId = await client("+919810000107");
  await made(personId);
  await aVisit({ person_id: personId, type: "consultation", first_seen_at: daysAgo(1) });

  expect(await milestones()).toMatchObject([{ event: "consultation_booked", state: "skipped", error: why }]);
});

// Erasure deleted their milestones: a refund Razorpay processes after it, or any later write, brings none back.
it("records nothing of an erased client", async () => {
  const personId = await client("+919810000108");
  await aPayment({ person_id: personId, razorpay_payment_id: "pay_erased", captured_at: daysAgo(3) });
  await env.DB.batch([
    env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(personId, AT),
    env.DB.prepare("DELETE FROM usage_events WHERE person_id = ?1").bind(personId),
  ]);

  await recordRefund(
    env.DB,
    { id: "rfnd_erased", payment_id: "pay_erased", amount: 100_000, status: "processed", created_at: 1_790_000_000 },
    NOW,
  );
  await aVisit({ person_id: personId, type: "consultation", first_seen_at: daysAgo(1) });
  await upkeep(personId);

  expect(await milestones()).toEqual([]);
});
