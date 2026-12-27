// How a kind's callers stand (src/domain/calls/kind-tries.ts), and an approval held to the tries that were read
// (src/domain/calls/call-kind-changes.ts). Everybody and every word in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { lastTests, triedNow, tryShown } from "../../../src/domain/calls/kind-tries.ts";
import { countedIn } from "../../../src/policy/call-tries.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aKindToTry, ARJUN, beforeItIsApproved, kindNow, NEHA } from "./trying-a-kind.ts";

let world: Awaited<ReturnType<typeof aKindToTry>>["world"];
let minutes: number;
beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ({ world } = await aKindToTry());
  minutes = 0;
});
const stand = async () => (await triedNow(env.DB, await kindNow())).tried;
const read = async () => countedIn((await stand()).callers);
/** Rings one with a caller, and answers how it is ended: by a yes and what is said of the facts. */
const rings = async (id: string, caller = 1) => {
  expect(await world.ring(id, (minutes += 20), { caller: `demo_booking_${String(caller)}` })).toEqual({
    state: "calling",
  });
  const call = `call-${String(world.rung.length)}`;
  return async (facts: "yes" | "partly" | "no", broken: number[] = []) => {
    world.ends(call, { scored: { lines: { asked: "yes", facts }, broken } });
    await world.minute((minutes += 1));
  };
};
const tried = async (id: string, facts: "yes" | "partly" | "no", caller = 1) => (await rings(id, caller))(facts);
const entry = async () =>
  JSON.parse(
    (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'call_kind.approve'").first<string>("detail")) ??
      "{}",
  ) as { tries?: string };

describe("how a kind stands", () => {
  it("is by its own words where it has no draft, and by both once it has one", async () => {
    await tried("live", "yes");
    expect(await stand()).toMatchObject({ alone: "nothing_new", counts: { rung: 1, not_rung: 3 } });
    await world.change({ brief: "Ask once." });
    expect(await stand()).toMatchObject({ stands: "not_tested", counts: { not_rung: 4 } });
    await tried("new", "no");
    expect(await stand()).toMatchObject({ stands: "worse", averages: { now: 100, next: 50 }, counts: { worse: 1 } });
  });

  it("forgets the tries of a draft that is changed, and has them again with the same words", async () => {
    await world.change({ brief: "Ask once." });
    await tried("one", "yes");
    await world.change({ brief: "Ask twice." });
    expect(await stand()).toMatchObject({ stands: "not_tested" });
    await world.change({ brief: "Ask once." });
    expect(await read()).toEqual(["one"]);
  });
});

describe("an approval", () => {
  it.each([
    ["not_tested", () => Promise.resolve()],
    ["nothing_to_compare", () => tried("new", "yes")],
    ["as_good", async () => (await tried("new", "yes"), tried("again", "yes", 2))],
    ["worse", () => tried("new", "no")],
  ])("keeps that its tries stood %s", async (stands, act) => {
    if (stands === "as_good" || stands === "worse") await tried("live", "yes");
    await world.change({ brief: "Ask once." });
    await act();
    expect(await world.approve(await read())).toEqual({ outcome: "done" });
    expect((await entry()).tries).toBe(stands);
  });

  it("keeps that nothing said was changed", async () => {
    await tried("live", "yes");
    await world.change({ low_below: 55 });
    expect(await world.approve(await read())).toEqual({ outcome: "done" });
    expect((await entry()).tries).toBe("nothing_said");
  });

  it("makes the draft's scores the ones to beat", async () => {
    await world.change({ brief: "Ask once." });
    await tried("one", "partly");
    await world.approve(await read());
    await world.change({ brief: "Ask twice." });
    await tried("two", "yes");
    expect(await stand()).toMatchObject({ stands: "as_good", averages: { now: 75, next: 100 } });
  });

  it("is refused where one ended worse since it was read", async () => {
    await world.change({ brief: "Ask once." });
    const first = await rings("a", 1);
    await tried("b", "yes", 2);
    const seen = await read();
    await first("no");
    expect(await world.approve(seen)).toEqual({ outcome: "conflict" });
    expect((await kindNow()).draft).not.toBeNull();
    expect(await world.approve(await read())).toEqual({ outcome: "done" });
  });

  it("is refused where one on the words before ended since, which it is to be held against", async () => {
    const before = await rings("live");
    await world.change({ brief: "Ask once." });
    await tried("new", "partly");
    const seen = await read();
    expect(await stand()).toMatchObject({ stands: "nothing_to_compare" });
    await before("yes");
    expect(await world.approve(seen)).toEqual({ outcome: "conflict" });
    expect(await stand()).toMatchObject({ stands: "worse" });
  });

  it("gives the last one scored whole, whichever words it was rung by, or the one asked for as it stands", async () => {
    await world.change({ brief: "Ask once." });
    await (
      await rings("one")
    )("no", [0]);
    const ring = await rings("two");
    const kind = await kindNow();
    expect(await tryShown(env.DB, kind, "two")).toMatchObject({ state: "calling", score: null, lines: [], turns: [] });
    expect(await tryShown(env.DB, kind, null)).toMatchObject({
      ...{ id: "one", staff: NEHA, score: 0, words: "newest", broken: [{ rule: "Say a price", why: null }] },
      ...{ lines: [{ answer: "yes" }, { answer: "no" }], turns: [{ who: "person", said: "Hello" }] },
    });
    await world.change({ brief: "Ask twice.", voice: "meera" });
    await ring("yes");
    expect(await tryShown(env.DB, await kindNow(), null)).toMatchObject({ id: "two", words: "earlier", voice: "asha" });
    expect(await tryShown(env.DB, { ...kind, id: "service_due" }, "two")).toBeNull();
  });

  it("gives each kind its last one scored on its newest words, and none once they change", async () => {
    await world.change({ brief: "Ask once." });
    await (
      await rings("one")
    )("yes");
    await rings("two");
    const last = async () => (await lastTests(env.DB, [await kindNow()])).get("demo_booking");
    expect(await last()).toEqual({ score: 100, at: (await world.row("one"))?.placed_at });
    await world.change({ brief: "Ask twice." });
    expect(await last()).toBeUndefined();
  });

  it("is refused where one ends after its tries were read and before it is written", async () => {
    await world.change({ brief: "Ask once." });
    const ring = await rings("a");
    const late = beforeItIsApproved(() => ring("no"));
    expect(await world.approve(await read(), 0, NEHA, late)).toEqual({ outcome: "conflict" });
    expect((await kindNow()).draft).not.toBeNull();
  });

  it("is not held by one that rings still, and is refused where none was said to be read", async () => {
    await world.change({ brief: "Ask once." });
    await rings("a");
    expect(await world.approve()).toEqual({ outcome: "done" });
    await world.change({ brief: "Ask twice." });
    await tried("b", "yes", 2);
    expect(await world.approve()).toEqual({ outcome: "conflict" });
  });

  it("is one person's of two who press at once", async () => {
    await world.change({ brief: "Ask once." });
    const both = await Promise.all([world.approve([], 0, NEHA), world.approve([], 0, ARJUN)]);
    expect(both.map(({ outcome }) => outcome).toSorted()).toEqual(["conflict", "done"]);
  });
});
