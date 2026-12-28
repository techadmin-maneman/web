// A call that made somebody's record while it went on, settled afterwards (src/domain/calls/settling-calls.ts): theirs, with one
// lead, which one call alone says it made. NOW is Monday 5 October 2026. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { cameToUsSql } from "../../../src/domain/calls/told-of-calls.ts";
import { asksWith, FRIDAY, NEW, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { lineToUs, named, over } from "./line-to-us.ts";
import { after } from "./someone-to-call.ts";

const DAY = 24 * 60;
let line = lineToUs();
let call = "";
beforeEach(async () => {
  await setUp();
  line = lineToUs();
  const reference = await rings(NEW);
  call = reference.replace(".0", "");
  const asked = { reference, day: FRIDAY, time: "11:30", pincode: SERVED, name: "Vikram", messages: true };
  expect((await asksWith("demo", JSON.stringify(asked))).body.answer).toBe("booked");
});

const all = async <Row>(sql: string): Promise<Row[]> => (await env.DB.prepare(sql).all<Row>()).results;
/** The calls kept, whose they are and whether each says it made the lead. */
const kept = () =>
  all<{ id: string; name: string; new_lead: number }>(
    `SELECT c.id, p.name, ${cameToUsSql("c")} FROM calls c JOIN people p ON p.id = c.person_id ORDER BY c.ended_at DESC`,
  );
const leads = () => all<{ id: string; created_at: string }>("SELECT id, created_at FROM leads");

it.each([
  ["as it is over", 3, {}],
  ["where the line dropped after the yes", 3, { seconds: 4, transcript: [] }],
  ["where the provider has it begin two minutes sooner", 3, { at: after(-2) }],
  ["where nobody could read it for a day", DAY + 1, null],
])("is theirs, and makes no second lead, %s", async (_what, at, more) => {
  if (more !== null) line.calls.set("theirs", over({ from: NEW, ...more }));
  const settled = await line.settles(at);
  expect(settled.map((each) => each.leadId)).toEqual([null]);
  expect(await kept()).toMatchObject([{ id: call, name: "Vikram", new_lead: 1 }]);
  expect((await leads()).map((each) => each.id)).toEqual([call]);
  expect(await all("SELECT id FROM slot_holds WHERE state = 'booked'")).toHaveLength(1);
});

it("keeps the name said as it booked where the call gives another later on", async () => {
  line.calls.set("theirs", over({ from: NEW, transcript: named("Rohit"), saidName: "Rohit" }));
  await line.settles(3);
  expect(await kept()).toMatchObject([{ name: "Vikram" }]);
});

it.each([
  ["before the one that booked", ["earlier", "theirs"]],
  ["after it", ["theirs", "earlier"]],
])("gives the lead to an earlier call of theirs read %s", async (_what, order) => {
  await line.rings("earlier", NEW, -60);
  await env.DB.prepare("UPDATE calls_to_us SET ask_at = '2027-01-01'").run();
  for (const [nth, id] of order.entries()) {
    line.calls.set(id, over({ from: NEW, at: id === "earlier" ? after(-60) : after(0) }));
    await env.DB.prepare("UPDATE calls_to_us SET ask_at = '2026-10-01' WHERE provider_call_id = ?1").bind(id).run();
    const [settled] = await line.settles(3 + nth);
    expect(settled?.leadId).toBeNull();
  }
  expect((await kept()).map(({ id, new_lead: isNew }) => [id === call, isNew])).toEqual([
    [true, 0],
    [false, 1],
  ]);
  expect(await leads()).toEqual([{ id: call, created_at: new Date(after(-60).getTime() + 40_000).toISOString() }]);
});
