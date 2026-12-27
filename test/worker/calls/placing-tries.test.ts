// A try asked for on the console, and what it comes to (src/domain/calls/placing-tries.ts, ending-tries.ts): who is rung
// and with what, when nobody is and no row is written, and how each ends. Everybody in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ringsFrom } from "../../../src/policy/calls.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aPerson } from "../fixtures/index.ts";
import { aKindToTry, ARJUN, DEMO, MOBILE, NEHA, staffed } from "./trying-a-kind.ts";

let world: Awaited<ReturnType<typeof aKindToTry>>["world"];
beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ({ world } = await aKindToTry());
});
const count = (table: string, where = "1") =>
  env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<number>("n");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
const DAY = 24 * 60;

describe("a try asked for", () => {
  it("rings the phone on the staff record as a client is rung, with no flow's words, and is entered once", async () => {
    expect(await world.ring("one")).toEqual({ state: "calling" });
    const [call] = world.rung;
    expect(call).toMatchObject({
      reference: "try:one",
      firstName: "Neha",
      mobileE164: MOBILE,
      language: "hi",
      script: "",
    });
    expect(call?.about).toContain('- First name: "Neha"');
    expect(await world.row("one")).toMatchObject({ state: "calling", staff: NEHA, caller_id: "demo_booking_1" });
    expect(JSON.stringify(await world.row("one"))).not.toContain(MOBILE);
    expect(await count("audit_log", "action = 'call_kind.test'")).toBe(1);
    expect(await count("calls")).toBe(0);
  });

  it("gives no name where the kind is not told it, as of a client", async () => {
    await world.change({ told: ["area_served"] });
    await world.ring("one");
    expect(world.rung[0]).toMatchObject({ firstName: null });
    expect(world.rung[0]?.about).not.toContain("Neha");
  });

  it.each([
    [
      "calls are off",
      "calls_off",
      () => {
        world.isOn = false;
      },
    ],
    [
      "it is before the hours",
      "closed",
      () => {
        world.times = { opens: 24 * 60 - 1, closes: 24 * 60 };
      },
    ],
    [
      "the hours are over",
      "closed",
      () => {
        world.times = { opens: 0, closes: 1 };
      },
    ],
    [
      "staging may not call the phone",
      "off_allowlist",
      () => {
        world.allowlist = ["+919810009999"];
      },
    ],
    ["they were let go", "nobody", () => env.DB.prepare("UPDATE staff SET active = 0").run()],
    ["they have no mobile", "nobody", () => env.DB.prepare("UPDATE staff SET mobile_e164 = NULL").run()],
    ["the mobile is a client's by now", "client", () => aPerson({ id: "p-client", mobile_e164: MOBILE })],
  ] as const)("is refused where %s, with no row and no entry", async (_, why, act) => {
    await act();
    expect(await world.ring("one")).toEqual({ state: "refused", why });
    expect([world.rung, await count("call_tries"), await count("audit_log", "action = 'call_kind.test'")]).toEqual([
      [],
      0,
      0,
    ]);
  });

  it.each([
    ["the draft changed since it was read", { revision: crypto.randomUUID() }, "conflict"],
    ["another team has the kind", { team: "care" }, "conflict"],
    ["there is no such kind", { kind: "no_such_kind" }, "conflict"],
    ["the caller is another kind's", { caller: "service_due_1" }, "no_caller"],
  ])("is refused where %s", async (_, asked, why) => {
    expect(await world.ring("one", 0, asked)).toEqual({ state: "refused", why });
    expect([world.rung, await count("call_tries")]).toEqual([[], 0]);
  });

  it("is refused of a retired kind", async () => {
    await env.DB.prepare("UPDATE call_kinds SET retired_at = ?1, retired_by = 'x' WHERE id = ?2")
      .bind(at(0), DEMO)
      .run();
    expect(await world.ring("one")).toEqual({ state: "refused", why: "conflict" });
  });

  it("is refused in an approval's words where the words still wait for something", async () => {
    await world.change({ scorecard: [] });
    expect(await world.ring("one")).toEqual({ state: "unready", why: { outcome: "missing", parts: ["scorecard"] } });
    expect(await count("call_tries")).toBe(0);
  });

  it.each([
    ["another's", "+919810004499"],
    ["nobody's", null],
  ])("rings nobody where the phone is %s by the time another try has let the kind go", async (_, mobile) => {
    await env.DB.prepare("UPDATE call_agents SET held_by = 'try:another', held_until = ?1").bind(at(60)).run();
    world.waits = async () => {
      await env.DB.prepare("UPDATE staff SET mobile_e164 = ?2 WHERE email = ?1").bind(NEHA, mobile).run();
      await env.DB.prepare("UPDATE call_agents SET held_by = NULL, held_until = NULL").run();
    };
    expect(await world.ring("one")).toEqual({ state: "not_placed" });
    expect(world.rung).toEqual([]);
  });

  it("rings nobody where the hours end while it waits, or they have no phone", async () => {
    world.times = { opens: 0, closes: 23 * 60 };
    world.clock = new Date("2026-12-24T17:45:00.000Z");
    expect(await world.ring("late")).toEqual({ state: "not_placed" });
    world.clock = null;
    await env.DB.prepare("UPDATE staff SET mobile_e164 = NULL WHERE email = ?1").bind(NEHA).run();
    expect(await world.ring("gone")).toEqual({ state: "refused", why: "nobody" });
    expect(world.rung).toEqual([]);
  });

  it("takes one phone at a time, whoever's record has it, and frees it when that ends or 15 minutes on", async () => {
    await staffed(ARJUN, MOBILE);
    const both = await Promise.all([world.ring("one"), world.ring("two", 0, { to: ARJUN })]);
    expect(both.map((each) => ("why" in each ? each.why : each.state)).toSorted()).toEqual(["calling", "phone_taken"]);
    expect(await world.ring("three", 14)).toEqual({ state: "refused", why: "phone_taken" });
    expect(await world.ring("four", 15)).toEqual({ state: "calling" });
    world.ends("call-2");
    await world.minute(16);
    expect(await world.ring("five", 17)).toEqual({ state: "calling" });
  });

  it("rings two phones for one draft, and the same request twice rings once", async () => {
    await staffed(ARJUN, "+919810004418");
    expect(await world.ring("one")).toEqual({ state: "calling" });
    expect(await world.ring("two", 0, { to: ARJUN })).toEqual({ state: "calling" });
    expect((await world.ring("two", 20, { to: ARJUN })).state).toBe("refused");
    expect(world.rung).toHaveLength(2);
  });
});

describe("what a try comes to", () => {
  it("is its score, by the words it was rung by though the draft changed as it rang", async () => {
    await world.change({ brief: "Ask once." });
    await world.ring("one");
    const said = (await world.row("one"))?.said;
    await world.change({ brief: "Ask twice.", scorecard: [] });
    world.ends("call-1", {
      scored: {
        lines: { asked: "yes", facts: "no" },
        broken: [],
        why: { lines: { facts: "It guessed." }, broken: {} },
      },
    });
    await world.minute(3);
    const row = await world.row("one");
    expect(row).toMatchObject({ state: "scored", score: 50, seconds: 60, ended_at: at(3), said, note: "They agreed." });
    expect(JSON.parse(String(row?.scored))).toMatchObject({
      lines: [{ key: "asked" }, { key: "facts", why: "It guessed." }],
    });
  });

  it.each([
    ["no answer", { result: "no_answer", seconds: 0 }, "nobody"],
    ["voicemail", { result: "voicemail", seconds: 9 }, "nobody"],
    ["a line turned down", { result: "busy", seconds: 0 }, "nobody"],
    [
      "every line not known",
      { scored: { lines: { asked: "not_known", facts: "not_known" }, broken: [] } },
      "not_scored",
    ],
    ["a rule broken with no line known", { scored: { lines: {}, broken: [0] } }, "scored"],
    ["somebody else heard", { spoke: "somebody_else" }, "scored"],
  ] as const)("of %s", async (_, ended, state) => {
    await world.ring("one");
    world.ends("call-1", ended);
    await world.minute(2);
    expect(await world.row("one")).toMatchObject({
      state,
      score: state === "scored" ? (expect.any(Number) as number) : null,
    });
    expect(world.looked).toEqual(["read call-1"]);
    await world.minute(3);
    expect(world.looked).toHaveLength(1);
  });

  it("stops nothing where they ask on it not to be called again", async () => {
    await world.ring("one");
    world.ends("call-1", { result: "asked_not_to_be_called" });
    await world.minute(2);
    expect(await world.row("one")).toMatchObject({ state: "scored" });
    expect(await count("consents")).toBe(0);
  });

  it("is written once, by the drawer or by the job", async () => {
    await world.ring("one");
    world.ends("call-1");
    await Promise.all([world.minute(2), world.minute(3)]);
    const row = await world.row("one");
    world.ends("call-1", { seconds: 5 });
    await world.minute(4);
    expect(await world.row("one")).toEqual(row);
  });

  it("is looked for where the ring was not answered, never placed again, and given up after 10 minutes", async () => {
    world.answers = () => ({ state: "unknown" });
    expect(await world.ring("one")).toEqual({ state: "placing" });
    expect(await world.ring("two", 16)).toEqual({ state: "placing" });
    world.found = () => ["a", "b"];
    await world.minute(16);
    expect((await world.row("one"))?.state).toBe("not_known");
    expect((await world.row("two"))?.state).toBe("placing");
    world.found = () => ["call-9"];
    await world.minute(17);
    expect(await world.row("two")).toMatchObject({ state: "calling", provider_call_id: "call-9" });
    expect(world.looked).toEqual(["find try:one", "find try:two", "find try:two"]);
    expect(world.rung).toHaveLength(2);
  });

  it("of one whose request died before the ring is not known after 10 minutes, and asks nobody", async () => {
    await world.ring("one");
    await env.DB.prepare("UPDATE call_tries SET state = 'placing', agent_id = NULL, provider_call_id = NULL").run();
    await world.minute(9);
    expect((await world.row("one"))?.state).toBe("placing");
    await world.minute(10);
    expect([(await world.row("one"))?.state, world.looked]).toEqual(["not_known", []]);
  });

  it("is read for a day, and given up in its time while calls are off", async () => {
    await world.ring("one");
    await world.minute(DAY - 1);
    expect((await world.row("one"))?.state).toBe("calling");
    world.isOn = false;
    await world.minute(DAY);
    expect(await world.row("one")).toMatchObject({ state: "not_known", ended_at: at(DAY) });
  });

  it("is given up in its time where reading it fails every time", async () => {
    await world.ring("one");
    vi.spyOn(world.provider, "read").mockRejectedValue(new Error("no answer"));
    await world.minute(5);
    expect(await world.row("one")).toMatchObject({ state: "calling" });
    await world.minute(24 * 60 + 1);
    expect(await world.row("one")).toMatchObject({ state: "not_known" });
  });

  it("waits for the next minute where this one has no outside call left, and is never another call's", async () => {
    await world.ring("one");
    world.ends("call-1", { reference: "try:another" });
    await world.minute(2, 0);
    expect(world.looked).toEqual([]);
    await world.minute(3);
    expect((await world.row("one"))?.state).toBe("calling");
  });
});

it("knows from when a call may go out", () => {
  const times = { opens: 600, closes: 1140 };
  const india = (time: string) => ringsFrom(times, new Date(`2026-12-27T${time}:00+05:30`));
  expect([india("09:59"), india("10:00"), india("18:59"), india("19:00")]).toEqual(["today", "now", "now", "tomorrow"]);
});
