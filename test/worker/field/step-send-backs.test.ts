// Ops sending a landed step back to the technician, with why (src/routes/ops/step-send-backs.ts, ADR 0246): the card
// says so, the step lands again even long after the close, landing clears it, and the audit names no word of why.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, HOUR_MS } from "../../../src/lib/durations.ts";
import { eraseByMobile, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, JOB, SAMEER, working } from "../job-fixtures.ts";

interface Story {
  sent_back: { kind: string; reason: string }[];
  may_send_back: string[];
}

interface Card {
  sent_back: { kind: string; reason: string; sent_at: string }[];
}

beforeEach(async () => {
  await markDatabase();
});

/** A service visit closed as done at NOW, on a clock the test moves. */
async function closedVisit() {
  const clock = { now: NOW };
  const job = await working("service", { now: () => clock.now });
  await job.workTo("outcome");
  await job.post(`/api/tech/jobs/${JOB}/outcome`, { outcome: "done" }, "event-outcome-01");
  return { job, clock };
}

describe("a step sent back", () => {
  it("is on the technician's card and the visit's drawer, with why, and is no longer offered there", async () => {
    const { job } = await closedVisit();
    const sent = await job.opsPost(`/api/visits/${JOB}/send-back`, {
      step: "consumables",
      reason: "Count the tape strips again.",
    });
    expect(sent.status).toBe(204);

    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<Card>();
    expect(card.sent_back).toEqual([
      { kind: "consumables", reason: "Count the tape strips again.", sent_at: NOW.toISOString() },
    ]);
    const story = await (await request(job.ops, `/api/visits/${JOB}/story`)).json<Story>();
    expect(story.sent_back).toMatchObject([{ kind: "consumables", reason: "Count the tape strips again." }]);
    expect(story.may_send_back).toEqual(["before_photos", "checklist", "after_photos"]);
  });

  it("lands again days after the close, which clears it, while a step not sent back is still refused", async () => {
    const { job, clock } = await closedVisit();
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "consumables", reason: "Count again." });
    clock.now = new Date(NOW.getTime() + 3 * DAY_MS);

    const again = await job.post(
      `/api/tech/jobs/${JOB}/consumables`,
      { items: [], short_reason: "other" },
      "event-consumables-02",
    );
    expect(again.status).toBe(202);
    expect((await (await job.get(`/api/tech/jobs/${JOB}`)).json<Card>()).sent_back).toEqual([]);

    const checklist = await job.post(`/api/tech/jobs/${JOB}/checklist`, { done: [] }, "event-checklist-02");
    expect(await checklist.json()).toMatchObject({ error: { code: "already_closed" } });
    // Once landed again, the consumables are closed like the rest.
    const third = await job.post(
      `/api/tech/jobs/${JOB}/consumables`,
      { items: [], short_reason: "other" },
      "event-consumables-03",
    );
    expect(await third.json()).toMatchObject({ error: { code: "already_closed" } });
  });

  it("leaves the kit at the last counts: corrected after the close, sent back days later, and sent twice", async () => {
    const clock = { now: NOW };
    const job = await working("service", { now: () => clock.now });
    await job.opsPost("/api/consumables", { name: "Tape strips", unit: "strip", sku_cost: 1200 });
    await job.opsPost("/api/stock/deliveries", { consumable_code: "tape_strips", quantity: 12 });
    await job.opsPost("/api/stock/transfers", {
      consumable_code: "tape_strips",
      quantity: 12,
      from: "central",
      to: IMRAN,
    });
    await job.workTo("consumables");
    const count = async (quantity: number, event: string) => {
      const body = { items: [{ code: "tape_strips", quantity }] };
      expect((await job.post(`/api/tech/jobs/${JOB}/consumables`, body, event)).status).toBe(202);
      const { holdings } = await (
        await request(job.ops, "/api/stock")
      ).json<{ holdings: { consumable_code: string; place_id: string; quantity: number }[] }>();
      return holdings.find((each) => each.consumable_code === "tape_strips" && each.place_id === IMRAN)?.quantity;
    };
    expect(await count(4, "event-counts-01")).toBe(8);
    await job.post(`/api/tech/jobs/${JOB}/photos`, { phase: "after" }, "event-after-01");
    const closed = await job.post(`/api/tech/jobs/${JOB}/outcome`, { outcome: "done" }, "event-outcome-01");
    expect(closed.status).toBe(202);

    clock.now = new Date(NOW.getTime() + HOUR_MS / 2);
    expect(await count(6, "event-counts-02")).toBe(6);
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "consumables", reason: "Count again." });
    clock.now = new Date(NOW.getTime() + 3 * DAY_MS);
    expect(await count(6, "event-counts-03")).toBe(6);
    // The same event replayed moves nothing either.
    expect(await count(6, "event-counts-03")).toBe(6);
  });

  it("is on the day's list from whatever day, naming the client only while the visit is unlocked", async () => {
    const { job, clock } = await closedVisit();
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "checklist", reason: "Tick the scalp check." });
    const listed = async () =>
      (await (await job.get("/api/tech/jobs")).json<{ sent_back: { id: string; client_name: string | null }[] }>())
        .sent_back;
    expect(await listed()).toEqual([expect.objectContaining({ id: JOB, client_name: "Rohit Malhotra" })]);

    // Days later the visit has locked again: it is still to fix, and its client is no longer named.
    clock.now = new Date(NOW.getTime() + 3 * DAY_MS);
    expect(await listed()).toEqual([expect.objectContaining({ id: JOB, client_name: null })]);
  });

  // A visit closed partly done is the technician's own close, not a change made under them.
  it("lands again on a visit closed partly done", async () => {
    const clock = { now: NOW };
    const job = await working("service", { now: () => clock.now });
    await job.workTo("outcome");
    await job.post(`/api/tech/jobs/${JOB}/outcome`, { outcome: "partial", reason: "client_stopped_it" }, "outcome-1");
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "checklist", reason: "Tick the scalp check." });
    clock.now = new Date(NOW.getTime() + 2 * HOUR_MS);

    const again = await job.post(`/api/tech/jobs/${JOB}/checklist`, { done: [] }, "event-checklist-02");
    expect(again.status).toBe(202);
  });

  it("groups a visit's steps, and lists none of another technician's or a cancelled visit", async () => {
    const { job } = await closedVisit();
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "checklist", reason: "Tick the scalp check." });
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "consumables", reason: "Count again." });
    const listed = async () =>
      (await (await job.get("/api/tech/jobs")).json<{ sent_back: { id: string; steps: string[] }[] }>()).sent_back;
    expect(await listed()).toEqual([expect.objectContaining({ id: JOB, steps: ["checklist", "consumables"] })]);

    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(JOB).run();
    expect(await listed()).toEqual([]);
    await env.DB.prepare("UPDATE appointments SET status = 'completed', technician_id = ?2 WHERE id = ?1")
      .bind(JOB, SAMEER)
      .run();
    expect(await listed()).toEqual([]);
  });

  it("goes with the client's erasure", async () => {
    const { job } = await closedVisit();
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "checklist", reason: "Tick the scalp check." });
    await eraseByMobile("+919810000001");
    const left = await env.DB.prepare("SELECT COUNT(*) AS rows FROM step_send_backs").first<{ rows: number }>();
    expect(left?.rows).toBe(0);
  });

  it("is audited by the visit and the step, never a word of why", async () => {
    const { job } = await closedVisit();
    await job.opsPost(`/api/visits/${JOB}/send-back`, { step: "checklist", reason: "Scalp line missing." });
    const { results } = await env.DB.prepare(
      "SELECT subject_id, detail FROM audit_log WHERE action = 'visit.step_send_back'",
    ).all<{ subject_id: string; detail: string }>();
    expect(results).toEqual([{ subject_id: JOB, detail: JSON.stringify({ step: "checklist" }) }]);
  });

  it("is refused without a reason, for a step not landed, twice, and for a visit outside the caller's reach", async () => {
    const job = await working("service");
    await job.workTo("consumables");
    const sendBack = (step: string, reason = "Again, please.") =>
      job.opsPost(`/api/visits/${JOB}/send-back`, { step, reason });

    expect((await sendBack("checklist", "  ")).status).toBe(400);
    expect((await sendBack("consumables")).status).toBe(409);
    expect((await sendBack("checklist")).status).toBe(204);
    expect((await sendBack("checklist")).status).toBe(409);
    const elsewhere = await job.opsPost("/api/visits/00000000-0000-4000-8000-000000000000/send-back", {
      step: "checklist",
      reason: "Again.",
    });
    expect(elsewhere.status).toBe(404);
  });
});
