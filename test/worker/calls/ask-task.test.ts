// Growth's task for a call that waits for a yes, and what they decide it by (src/domain/calls/ask-task.ts).

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { NOW as CLOCK } from "../clock.ts";
import { request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { after, MOBILE, NOW, PERSON, proves, run, someoneAskedAbout } from "./someone-to-call.ts";

const GROWTH = "growth@maneman.test";
const CARE = "care@maneman.test";

beforeEach(async () => {
  await someoneAskedAbout();
  await listStaff(GROWTH, ["growth:view:national"]);
  await listStaff(CARE, ["customer_care:manage:national"]);
  await enforce();
});

const reads = (email: string, path: string) => request(opsAs(person(email)), path);
async function board(email = GROWTH) {
  const { groups } = await (
    await reads(email, "/api/tasks")
  ).json<{ groups: { group: string; tasks: Record<string, unknown>[] }[] }>();
  return groups.filter(({ group }) => group === "call_this_number").flatMap(({ tasks }) => tasks);
}

it("is Growth's, due by the call's own time, with no more of them than the list needs", async () => {
  expect(await board()).toEqual([
    expect.objectContaining({
      id: "a-1",
      person: { id: PERSON, name: "Karan Bhatia" },
      due: after(24 * 60).toISOString(),
      since: NOW.toISOString(),
      facts: {
        group: "call_this_number",
        flow: "credits",
        flow_name: expect.any(String) as string,
        step: "first",
        nth: 1,
        channel: "direct",
      },
    }),
  ]);
  expect(JSON.stringify(await board())).not.toContain(MOBILE);
  expect(await board(CARE)).toEqual([]);
});

it("is due by the close of the last hours for calls, where those come before the call's own time", async () => {
  await run("UPDATE flow_steps_done SET due_at = ?1", after(8.5 * 60).toISOString());
  expect(await board()).toEqual([expect.objectContaining({ due: after(7.5 * 60).toISOString() })]);
});

it("says which of its flow's calls it is", async () => {
  await run(
    `UPDATE flow_versions SET definition = json_insert(definition, '$.steps[#]',
       json_set(json_extract(definition, '$.steps[0]'), '$.id', 'again')) WHERE version = 3`,
  );
  await run("UPDATE flow_runs SET on_step = 'again'");
  await run("UPDATE flow_steps_done SET step = 'again'");
  await run("UPDATE calls SET flow_step = 'again'");
  expect(await board()).toEqual([
    expect.objectContaining({ facts: expect.objectContaining({ step: "again", nth: 2 }) as unknown }),
  ]);
});

it.each([
  ["their number is proved", () => proves()],
  [
    "they ask us to stop",
    () => env.DB.batch(toldToStop(env.DB, { personId: PERSON, source: "on_call", requestId: "stop", now: NOW })),
  ],
  ["their number changes", () => run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON)],
  ["they are erased", () => run("UPDATE people SET erased_at = ?1 WHERE id = ?2", NOW.toISOString(), PERSON)],
  ["their flow ends", () => run("UPDATE flow_runs SET ended_at = ?1, outcome = 'left'", NOW.toISOString())],
  ["the call's time passes", () => run("UPDATE flow_steps_done SET due_at = '2020-01-01T00:00:00.000Z'")],
  ["it is ended", () => run("UPDATE call_asks SET outcome = 'let_go', ended_at = ?1", NOW.toISOString())],
  ["the call is dropped", () => run("UPDATE calls SET state = 'dropped'")],
  ["the visit it is ahead of moves", () => run("UPDATE flow_steps_done SET ahead_of = '2026-10-06T06:00:00.000Z'")],
  ["its step has another call", () => run("UPDATE flow_steps_done SET made_id = 'c-9'")],
  ["its step is done", () => run("UPDATE flow_steps_done SET state = 'done', result = 'no_answer'")],
  ["their run is at another step", () => run("UPDATE flow_runs SET on_step = 'quiet'")],
] as const)("goes at once when %s", async (_, happens: () => Promise<unknown>) => {
  expect(await board()).toHaveLength(1);
  await happens();
  expect(await board()).toEqual([]);
});

it("says who left the number, how, and what the call would say to them", async () => {
  await run(
    `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id, pincode)
     VALUES ('lead-left', ?1, ?2, 'waitlist', 'crown', 'left', '110001')`,
    PERSON,
    after(-10).toISOString(),
  );
  await run(
    `UPDATE flow_versions SET definition = json_set(definition, '$.steps[0].script.hi', 'नमस्ते {{1}}') WHERE version = 3`,
  );
  const shown = await reads(GROWTH, "/api/call-asks/a-1");
  expect(await shown.json()).toEqual({
    mobile: MOBILE,
    channel: "direct",
    campaign: null,
    left: { at: after(-10).toISOString(), source: "waitlist" },
    pincode: "110001",
    city: expect.toBeOneOf([null, expect.any(String)]) as string | null,
    loss_extent: "crown",
    says: { en: "Hello from Mane Man", hi: "नमस्ते Karan" },
  });
  expect((await reads(CARE, "/api/call-asks/a-1")).status).toBe(403);
});

it("is shown an hour after it ended to whoever had it open, and no longer", async () => {
  const endedMinutesAgo = (minutes: number) =>
    run(
      "UPDATE call_asks SET outcome = 'dont_call', decided_by = 'neha@example.com', ended_at = ?1",
      new Date(CLOCK.getTime() - minutes * 60_000).toISOString(),
    );
  await endedMinutesAgo(50);
  expect((await reads(GROWTH, "/api/call-asks/a-1")).status).toBe(200);
  await endedMinutesAgo(70);
  expect((await reads(GROWTH, "/api/call-asks/a-1")).status).toBe(404);
});

it("shows nobody erased, nor the next number of someone who changed theirs", async () => {
  await run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON);
  expect((await reads(GROWTH, "/api/call-asks/a-1")).status).toBe(404);
  await run("UPDATE call_asks SET number_left_at = NULL");
  await run("UPDATE people SET erased_at = ?1 WHERE id = ?2", NOW.toISOString(), PERSON);
  expect((await reads(GROWTH, "/api/call-asks/a-1")).status).toBe(404);
});
