// A client halfway through a flow (docs/decisions/0439-the-flow-engine.md) who is merged, changes number or is erased as
// staff do it: a run follows the person, so what is still to come goes once, to whoever they are now, or to nobody. Their
// check-ins are due 2 and 21 days after their fit. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { aConsent, aTechnician, aVisit } from "../fixtures/index.ts";
import { markDatabase } from "../basics.ts";
import { eraseByMobile } from "../erasing.ts";
import { askToChange, confirmChange, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "../merging/merged.ts";
import { followUp } from "./timed-pass.ts";

/** 6 pm in India on 21 September, and so many days later. */
const evening = (days = 0) => new Date(Date.parse("2026-09-21T12:30:00Z") + days * 86_400_000);
const checkIn = (days = 0) => followUp(evening(days), { first: 2, second: 21 }, 18);
const messages = () =>
  rows("SELECT m.kind, m.person_id FROM outbound_messages m WHERE m.kind LIKE '%check_in' ORDER BY m.created_at");
const runs = () => rows("SELECT person_id, outcome FROM flow_runs");

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await twoRecords();
  for (const person of [KEPT, MERGED]) await aConsent(person);
  await aVisit({
    person_id: MERGED,
    type: "first_fit",
    status: "completed",
    window_start: "2026-09-19T04:30:00.000Z",
    technician_id: "t1",
  });
  expect(await checkIn()).toHaveLength(1);
});

describe("a client halfway through a flow", () => {
  it("has the rest once, on the record kept, after a merge", async () => {
    expect(await merge(KEPT, MERGED, evening(1))).toBe("merged");
    expect(await checkIn(1)).toEqual([]);
    expect(await checkIn(19)).toHaveLength(1);
    expect(await checkIn(19)).toEqual([]);
    expect(await messages()).toEqual([
      { kind: "first_check_in", person_id: KEPT },
      { kind: "second_check_in", person_id: KEPT },
    ]);
    expect(await runs()).toMatchObject([{ person_id: KEPT }]);
  });

  it("has the rest once after a change of number", async () => {
    await askToChange("change", MERGED, "+919876533333", evening());
    expect(await confirmChange("change", evening(1))).toEqual({ personId: MERGED });
    expect(await checkIn(1)).toEqual([]);
    expect(await checkIn(19)).toHaveLength(1);
    expect(await messages()).toEqual([
      { kind: "first_check_in", person_id: MERGED },
      { kind: "second_check_in", person_id: MERGED },
    ]);
    expect(await runs()).toMatchObject([{ person_id: MERGED }]);
  });

  it("is given in their data what became of each message, not that it was queued", async () => {
    const steps = async () => (await readPersonData(env.DB, env.BACKUPS, MERGED)).flow_steps;
    const step = { name: "After a fit", kind: "message", message: "first_check_in" };
    expect(await steps()).toMatchObject([{ ...step, result: "queued" }]);
    for (const state of ["skipped", "failed", "sent"]) {
      await env.DB.prepare("UPDATE outbound_messages SET state = ?1 WHERE kind = 'first_check_in'").bind(state).run();
      expect(await steps()).toMatchObject([{ ...step, result: state }]);
    }
    // Written without their consent, and gone after all once they gave it.
    await env.DB.prepare("UPDATE flow_steps_done SET result = 'not_sent'").run();
    expect(await steps()).toMatchObject([{ ...step, result: "sent" }]);
    // One found already there, sent by the release before, is told of by the messages alone.
    await env.DB.prepare("UPDATE flow_steps_done SET made_id = NULL").run();
    expect(await steps()).toEqual([]);
  });

  it("has nothing more once erased, and no run is kept of them or started again", async () => {
    expect(await eraseByMobile(SECOND, evening(1))).not.toBeNull();
    expect(await runs()).toEqual([]);
    expect(await rows("SELECT step FROM flow_steps_done")).toEqual([]);
    expect(await checkIn(1)).toEqual([]);
    expect(await checkIn(19)).toEqual([]);
    expect(await runs()).toEqual([]);
  });
});
