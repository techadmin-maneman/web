// A client halfway through a flow (docs/decisions/0439-the-flow-engine.md) who is merged, changes number or is erased as
// staff do it: a run follows the person, so what is still to come goes once, to whoever they are now, or to nobody. They
// were fitted on 19 September 2026, so their check-ins are due on 21 September and 10 October. Everyone is made up.

import { beforeEach, describe, expect, it } from "vitest";
import { aConsent, aTechnician, aVisit } from "../fixtures/index.ts";
import { eraseByMobile, markDatabase } from "../helpers.ts";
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

  it("has nothing more once erased, and no run is kept of them or started again", async () => {
    expect(await eraseByMobile(SECOND, evening(1))).not.toBeNull();
    expect(await runs()).toEqual([]);
    expect(await rows("SELECT step FROM flow_steps_done")).toEqual([]);
    expect(await checkIn(1)).toEqual([]);
    expect(await checkIn(19)).toEqual([]);
    expect(await runs()).toEqual([]);
  });
});
