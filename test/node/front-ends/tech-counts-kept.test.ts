// A visit's consumables kept beside the outbox (apps/tech/src/store/counts.ts, deliver-counts.ts): the kit moves by the
// difference between one landing and the next, so the step opens on the last counts given, and those are the last to land.

import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Counts,
  byCode,
  countsOn,
  dropGiven,
  forgetOldCounts,
  keepGiven,
  keepSent,
  keptCounts,
} from "../../../apps/tech/src/store/counts.ts";
import { deviceRecord, sameHands, wipe } from "../../../apps/tech/src/store/db.ts";
import { deleteWork, deliverCounts, giveCounts, lastCounts } from "../../../apps/tech/src/store/deliver-counts.ts";
import { events, queue, replay, sendAgain } from "../../../apps/tech/src/store/outbox.ts";
import { leaveSignedOut, settleSetAside } from "../../../apps/tech/src/store/set-aside.ts";
import { settleFirst } from "../../../apps/tech/src/store/settled.ts";
import { HOUR, numbers, throughSeeds } from "./tech-counts-fixtures.ts";
import { accepted, api } from "./tech-outbox-replay-fixtures.ts";

const VISIT = "visit-a";
const STARTS = "2030-09-19T04:00:00.000Z";
const SENT_BACK = "2030-09-25T06:00:00.000Z";
const DAY = 24 * 60 * 60 * 1000;

/** Whether the phone's store takes writes, and what it does with one it does not. */
const phone = vi.hoisted(() => ({ refuses: null as ((store: string) => Error | null) | null }));
vi.mock("../../../apps/tech/src/store/db.ts", async (original) => {
  const db = await original<typeof import("../../../apps/tech/src/store/db.ts")>();
  const held = <A extends readonly unknown[], R>(
    storeOf: (first: unknown) => string,
    act: (...args: A) => Promise<R>,
  ) => {
    return (...args: A): Promise<R> => {
      const refusal = phone.refuses?.(storeOf(args[0])) ?? null;
      return refusal === null ? act(...args) : Promise.reject(refusal);
    };
  };
  const named = (first: unknown) => String(first);
  return {
    ...db,
    addUnless: held(() => "outbox", db.addUnless),
    put: held(named, db.put as (name: string, value: object) => Promise<void>),
    remove: held(named, db.remove as (name: string, key: IDBValidKey) => Promise<void>),
    update: held(named, db.update as (name: string, key: IDBValidKey, to: unknown) => Promise<void>),
  };
});

const tape = (quantity: number): Counts => ({ items: [{ code: "tape", quantity }] });
const give = (body: Counts, again: string | null = null, expected: readonly string[] = ["tape"]) =>
  giveCounts(VISIT, { body, starts_at: STARTS, again, expected });
/** Tape, and an item ops may delete while nothing landed names it. */
const withGlue = (quantity: number): Counts => ({ items: [...tape(quantity).items, { code: "glue", quantity: 1 }] });
/** What the step sends, opened on a card that offers these and Next pressed; null where it was never sent. */
async function goesAgain(offered: readonly string[]): Promise<Counts | null> {
  const kept = await lastCounts(VISIT);
  const card = offered.map((code) => ({ code, expected: 0 }));
  return kept.last === null ? null : { ...kept.last, items: countsOn(card, kept, new Map()).items };
}
const steps = async () => (await events()).filter((event) => event.kind === "consumables");
const bodies = async () => (await steps()).map((event) => event.body);
const visit = async () => (await keptCounts())[VISIT];

/** The API with no signal until `online`, then keeping what lands in order. */
function kit() {
  const landed: unknown[] = [];
  const state = { online: false, answer: null as { status: number; json: unknown } | null };
  api((method, _url, body) => {
    if (!state.online) return "offline";
    if (state.answer !== null) return state.answer;
    if (method === "POST") landed.push(JSON.parse(String(body)));
    return accepted;
  });
  return { landed, state };
}

/** Rounds until nothing changes: each landing may let newer counts into the outbox. */
async function sendAll(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await replay();
    await deliverCounts();
  }
}

const refusal = (status: number, code: string, fields: readonly string[] = []) => ({
  status,
  json: { error: { code, request_id: "r", fields } },
});

beforeEach(() => {
  vi.stubGlobal("document", { visibilityState: "hidden", querySelector: () => null });
});

afterEach(async () => {
  phone.refuses = null;
  await replay().catch(() => undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await wipe();
  await settleFirst(() => Promise.resolve());
});

describe("counts given at the consumables step", () => {
  it("are the outbox's as soon as it has them", async () => {
    kit();
    await give(tape(2));
    expect(await bodies()).toEqual([tape(2)]);
    expect((await visit())?.given).toBeUndefined();
  });

  it("wait beside a first still on the phone, and follow it once", async () => {
    const { landed, state } = kit();
    await give(tape(2));
    await give(tape(3));
    await give(tape(5));
    expect(await bodies()).toEqual([tape(2)]);
    expect((await lastCounts(VISIT)).last).toEqual(tape(5));

    state.online = true;
    await sendAll();
    expect(landed).toEqual([tape(2), tape(5)]);
    expect(await steps()).toEqual([]);
    expect(await lastCounts(VISIT)).toMatchObject({ last: tape(5), landed: tape(5) });
  });

  it("put back to the first's while it waits send nothing more", async () => {
    const { landed, state } = kit();
    await give(tape(2));
    await give(tape(3));
    await give(tape(2));
    state.online = true;
    await sendAll();
    expect(landed).toEqual([tape(2)]);
  });

  it("are not sent again as they landed, whatever order the items are in", async () => {
    const { landed, state } = kit();
    state.online = true;
    const both: Counts = { items: [...tape(2).items, { code: "solvent", quantity: 5 }], short_reason: "ran_out" };
    await give(both);
    await sendAll();
    await give({ ...both, items: [...both.items].reverse() });
    await sendAll();
    expect(landed).toEqual([both]);
    await give({ ...both, short_reason: "other" });
    await sendAll();
    expect(landed).toHaveLength(2);
  });

  it("go again unchanged where ops sent the step back since, and once", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(STARTS) });
    const { landed, state } = kit();
    state.online = true;
    await give(tape(2));
    await sendAll();
    vi.setSystemTime(Date.parse(SENT_BACK) + 60_000);
    await give(tape(2), SENT_BACK);
    await sendAll();
    expect(landed).toEqual([tape(2), tape(2)]);
    // The card not read since still says it was sent back.
    await give(tape(2), SENT_BACK);
    await sendAll();
    expect(landed).toHaveLength(2);
  });

  it("answered as recorded before leave a send-back unanswered", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(SENT_BACK) + 60_000 });
    const { landed, state } = kit();
    await keepSent({ job_id: VISIT, seq: 1, body: tape(2) }, true, sameHands());
    state.online = true;
    await give(tape(2), SENT_BACK);
    await sendAll();
    expect(landed).toEqual([tape(2)]);
  });

  it("put a refused step right at a press, and never without one", async () => {
    const { landed, state } = kit();
    await give(tape(2));
    await give(tape(3));
    Object.assign(state, { online: true, answer: refusal(400, "invalid_request") });
    await sendAll();
    expect(await steps()).toMatchObject([{ state: "refused", body: tape(2) }]);
    expect((await lastCounts(VISIT)).last).toEqual(tape(3));

    state.answer = null;
    await give(tape(3));
    await sendAll();
    expect(landed).toEqual([tape(3)]);
  });

  it("keep a stuck step's event ID where they are the same", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(STARTS) });
    const { state } = kit();
    const both: Counts = { items: [...tape(2).items, { code: "solvent", quantity: 5 }] };
    await give(both);
    vi.setSystemTime(Date.parse(STARTS) + 2 * DAY);
    Object.assign(state, { online: true, answer: refusal(500, "internal_error") });
    await replay();
    const [stuck] = await steps();
    expect(stuck).toMatchObject({ state: "refused", note: "stuck" });
    state.online = false;
    await give({ items: [...both.items].reverse() });
    expect(await steps()).toMatchObject([{ id: stuck?.id, state: "waiting" }]);
    await sendAgain(VISIT);
  });

  it("stopped after the close go again only once ops send the step back", async () => {
    const { landed, state } = kit();
    await give(tape(2));
    Object.assign(state, { online: true, answer: refusal(409, "already_closed") });
    await sendAll();
    await give(tape(4));
    expect(await steps()).toMatchObject([{ state: "superseded", body: tape(2) }]);

    state.answer = null;
    await give(tape(4), SENT_BACK);
    await sendAll();
    expect(landed).toEqual([tape(4)]);
  });

  it("never go once the visit's work is deleted, and are what the step opens on and sends", async () => {
    const { landed, state } = kit();
    await give(tape(2));
    await give(tape(3));
    await deleteWork(VISIT);
    expect(await steps()).toEqual([]);
    expect(await visit()).toMatchObject({ sent: { body: tape(3), unsure: true } });

    state.online = true;
    await sendAll();
    expect(landed).toEqual([]);
    await give(tape(3));
    await sendAll();
    expect(landed).toEqual([tape(3)]);
    expect((await visit())?.sent?.unsure).toBeUndefined();
  });

  it("refused for an item doubt what never landed, after a delete too, and land without it", async () => {
    const { landed, state } = kit();
    state.online = true;
    await give(tape(2));
    await sendAll();
    state.answer = refusal(400, "invalid_request", ["items"]);
    await give(withGlue(3));
    await sendAll();
    expect((await lastCounts(VISIT)).doubted).toEqual(["glue"]);

    await deleteWork(VISIT);
    expect((await lastCounts(VISIT)).last).toEqual(withGlue(3));
    expect((await lastCounts(VISIT)).doubted).toContain("glue");
    state.answer = null;
    await give(tape(3));
    await sendAll();
    expect(landed).toEqual([tape(2), tape(3)]);
    expect((await lastCounts(VISIT)).doubted).toEqual([]);
  });

  it("refused for a deleted item beside a retired one leave out the one the API names, after a delete too", async () => {
    const { landed, state } = kit();
    Object.assign(state, { online: true, answer: refusal(400, "invalid_request", ["items", "items.dye"]) });
    await give({ items: [...withGlue(2).items, { code: "dye", quantity: 1 }] });
    await sendAll();
    expect(await goesAgain(["tape"])).toEqual(withGlue(2));
    await deleteWork(VISIT);
    expect(await goesAgain(["tape"])).toEqual(withGlue(2));

    state.answer = null;
    await give((await goesAgain(["tape"])) ?? tape(0));
    await sendAll();
    expect(landed).toEqual([withGlue(2)]);
  });

  it.each([
    ["the work deleted since", ["tape"], true],
    ["more expected since", ["tape", "dye"], false],
  ])("that landed stay on the list of an API that names none, with %s", async (_what, expected, isDeleted) => {
    const { landed, state } = kit();
    state.online = true;
    await give(withGlue(2));
    await sendAll();
    state.answer = refusal(400, "invalid_request", ["items"]);
    await give({ items: [...withGlue(2).items, { code: "dye", quantity: 1 }] }, null, expected);
    await sendAll();
    if (isDeleted) await deleteWork(VISIT);
    expect(await goesAgain(["tape"])).toEqual(withGlue(2));

    state.answer = null;
    await give((await goesAgain(["tape"])) ?? tape(0));
    await sendAll();
    expect(landed.at(-1)).toEqual(withGlue(2));
  });

  it("refused for another reason, or not at all, doubt no item", async () => {
    const { state } = kit();
    await give(withGlue(2));
    expect((await lastCounts(VISIT)).doubted).toEqual([]);
    Object.assign(state, { online: true, answer: refusal(400, "invalid_request", ["short_reason"]) });
    await sendAll();
    expect((await lastCounts(VISIT)).doubted).toEqual([]);
  });

  it("go again unchanged where the visit expects more than it did, and only then", async () => {
    const { landed, state } = kit();
    state.online = true;
    const short: Counts = { ...tape(1), short_reason: "not_needed" };
    for (const expected of [["tape"], ["tape"], ["tape", "dye"], ["tape", "dye"], ["dye"]]) {
      await give(short, null, expected);
      await sendAll();
    }
    expect(landed).toEqual([short, short]);
    expect((await lastCounts(VISIT)).expected).toEqual(["dye"]);
  });

  it("leave what landed as it was where a delete takes no such step", async () => {
    const { state } = kit();
    state.online = true;
    await give(tape(2));
    await sendAll();
    await deleteWork(VISIT);
    expect((await visit())?.sent).toMatchObject({ body: tape(2) });
    expect((await visit())?.sent?.unsure).toBeUndefined();
  });

  it("keep the visit's work where they cannot be let go", async () => {
    kit();
    await give(tape(2));
    await give(tape(3));
    phone.refuses = (store) => (store === "device" ? new Error("the store is gone") : null);
    await expect(deleteWork(VISIT)).rejects.toThrow("gone");
    phone.refuses = null;
    expect(await bodies()).toEqual([tape(2)]);
    expect((await lastCounts(VISIT)).last).toEqual(tape(3));
  });

  it("fail the press on a phone with no room, and go once it has some", async () => {
    kit();
    phone.refuses = (store) => (store === "device" ? new Error("no room") : null);
    await expect(give(tape(2))).rejects.toThrow("no room");
    phone.refuses = (store) => (store === "outbox" ? new Error("no room") : null);
    await expect(give(tape(3))).rejects.toThrow("no room");
    phone.refuses = null;
    expect(await steps()).toEqual([]);
    await deliverCounts();
    expect(await bodies()).toEqual([tape(3)]);
  });

  it("stop the round where what landed cannot be written down, and the same event goes again", async () => {
    const { state } = kit();
    await give(tape(2));
    state.online = true;
    phone.refuses = (store) => (store === "device" ? new Error("no room") : null);
    await expect(replay()).rejects.toThrow("no room");
    expect(await steps()).toMatchObject([{ state: "waiting" }]);
    phone.refuses = null;
    await sendAll();
    expect((await visit())?.sent?.body).toEqual(tape(2));
  });

  it("are kept as they land from a step an earlier build queued", async () => {
    const { state } = kit();
    await queue("consumables", VISIT, tape(4), STARTS);
    expect((await lastCounts(VISIT)).last).toEqual(tape(4));
    state.online = true;
    await replay();
    expect(await lastCounts(VISIT)).toMatchObject({ last: tape(4), landed: tape(4) });
  });

  it("of an older step never take a newer one's place", async () => {
    await keepSent({ job_id: VISIT, seq: 5, body: tape(5) }, false, sameHands());
    await keepSent({ job_id: VISIT, seq: 4, body: withGlue(4) }, false, sameHands());
    expect((await visit())?.sent).toMatchObject({ body: tape(5), seq: 5 });
    // It landed all the same, so the API knows its items.
    expect((await visit())?.known).toEqual(["tape", "glue"]);
  });

  it("answered twice stand as their first answer said", async () => {
    await keepSent({ job_id: VISIT, seq: 5, body: tape(5) }, false, sameHands());
    await keepSent({ job_id: VISIT, seq: 5, body: tape(5) }, true, sameHands());
    expect((await visit())?.sent?.replayed).toBeUndefined();
  });

  it("given since are not let go with the ones before them", async () => {
    const given = { body: tape(2), starts_at: STARTS, again: null, expected: ["tape"] };
    await keepGiven(VISIT, { ...given, press: "first" }, sameHands());
    await keepGiven(VISIT, { ...given, press: "second" }, sameHands());
    await dropGiven(VISIT, { ...given, press: "first" }, sameHands());
    expect((await visit())?.given?.press).toBe("second");
  });

  it("go to nobody once the phone is cleared", async () => {
    const theirs = sameHands();
    await wipe();
    await keepSent({ job_id: VISIT, seq: 1, body: tape(1) }, false, theirs);
    expect(await deviceRecord("counts")).toBeNull();
  });

  it("stay for a technician switched off, and go before another's day", async () => {
    kit();
    await give(tape(2));
    await give(tape(3));
    await leaveSignedOut("technician_inactive", { who: "one" });
    expect(await deviceRecord("counts")).not.toBeNull();
    await settleSetAside("two");
    expect(await deviceRecord("counts")).toBeNull();
  });

  it("two windows give at once end at one of the two, sent last", async () => {
    const { landed, state } = kit();
    await Promise.all([give(tape(2)), give(tape(3))]);
    state.online = true;
    await sendAll();
    expect(landed.at(-1)).toEqual(tape(3));
  });
});

describe("counts typed at the open step, its card read again under them", () => {
  const card = (expected: Readonly<Record<string, number>>) =>
    Object.entries(expected).map(([code, each]) => ({ code, expected: each }));
  const goes = (...[offered, kept, typed]: Parameters<typeof countsOn>) =>
    Object.fromEntries(byCode({ items: countsOn(offered, kept, typed).items }));

  it("stand where the visit expects none of the item any more", () => {
    const first = { last: null, doubted: [] };
    const typed = new Map([["dye", 2]]);
    expect(goes(card({ tape: 2, dye: 1 }), first, typed)).toEqual({ tape: 2, dye: 2 });
    expect(goes(card({ tape: 2, dye: 0 }), first, typed)).toEqual({ tape: 2, dye: 2 });
  });

  it.each([
    [2, { tape: 2, glue: 2 }],
    [0, { tape: 2 }],
  ])("stand at %i where the item is retired, and what was sent before does not come back", (count, sent) => {
    const kept = { last: withGlue(2), doubted: [] };
    expect(goes(card({ tape: 2 }), kept, new Map([["glue", count]]))).toEqual(sent);
    expect(goes(card({ tape: 2 }), kept, new Map())).toEqual({ tape: 2, glue: 1 });
  });

  it("go no more only where the item is in doubt and off the card", () => {
    const kept = { last: withGlue(2), doubted: ["glue"] };
    const typed = new Map([["glue", 3]]);
    expect(goes(card({ tape: 2 }), kept, typed)).toEqual({ tape: 2 });
    expect(goes(card({ tape: 2, glue: 0 }), kept, typed)).toEqual({ tape: 2, glue: 3 });
  });

  it("keep an item just added below those the card opened with", () => {
    const offered = card({ dye: 0, tape: 2 });
    expect(countsOn(offered, { last: null, doubted: [] }, new Map([["dye", 1]])).shown).toEqual(["tape", "dye"]);
  });
});

describe("how long counts are kept", () => {
  it("thirty days from their landing, longer while sent back, and always while unsent", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(STARTS) });
    kit();
    await give(tape(2));
    await give(tape(3));
    for (const job_id of ["old", "back"]) await keepSent({ job_id, seq: 1, body: tape(1) }, false, sameHands());
    vi.setSystemTime(Date.parse(STARTS) + 29 * DAY);
    await keepSent({ job_id: "late", seq: 2, body: tape(1) }, false, sameHands());
    await forgetOldCounts(new Set());
    expect(Object.keys(await keptCounts()).sort()).toEqual(["back", "late", "old", VISIT].sort());

    vi.setSystemTime(Date.parse(STARTS) + 31 * DAY);
    await forgetOldCounts(new Set(["back"]));
    expect(Object.keys(await keptCounts()).sort()).toEqual(["back", "late", VISIT].sort());
  });
});

const SEEDS = 60;
const MOVES = 14;

/** What each run reached, so a run that never gets to a case is seen. */
const reached = {
  ...{ recorded: 0, replayed: 0, stopped: 0, "after the hour": 0, killed: 0, deleted: 0, "sent back": 0 },
  "an item refused": 0,
};

/** The API as the kit sees it: one record an event ID, the last recorded what the kit stands at. */
function ledger(random: () => number) {
  const recorded = new Set<string>();
  const is = {
    /** Whether a refusal names the item, as an API before that did not. */
    names: random() < 0.5,
    ...{ calm: false, taken: null as Counts | null, closed: null as number | null, back: null as number | null },
    /** An item of the counts: recorded once, or deleted by ops, never both. */
    glue: "offered" as "offered" | "recorded" | "deleted",
  };
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    const say = (status: number, json: unknown) => Promise.resolve(Response.json(json, { status }));
    const fails = (code: string, status: number, fields: readonly string[] = []) =>
      say(status, { error: { code, request_id: "r", fields } });
    if (!url.endsWith("/consumables")) return fails("internal_error", 500);
    const luck = is.calm ? 1 : random();
    if (luck < 0.2) return Promise.reject(new TypeError("Failed to fetch"));
    if (luck < 0.25) return fails("internal_error", 500);
    if (luck < 0.3) return fails("invalid_request", 400);
    const id = String(new Headers(init.headers).get("X-Client-Event-Id"));
    const isReplay = recorded.has(id);
    if (isReplay) reached.replayed += 1;
    else {
      if (is.back === null && is.closed !== null && Date.now() - is.closed > HOUR) {
        reached["after the hour"] += 1;
        return fails("already_closed", 409);
      }
      if ((init.body as string).includes("glue")) {
        if (is.glue === "deleted") {
          reached["an item refused"] += 1;
          return fails("invalid_request", 400, is.names ? ["items", "items.glue"] : ["items"]);
        }
        is.glue = "recorded";
      }
      reached.recorded += 1;
      recorded.add(id);
      is.taken = JSON.parse(init.body as string) as Counts;
      is.back = null;
    }
    if (luck < 0.4) return Promise.reject(new TypeError("Failed to fetch"));
    if (luck < 0.5) return fails("internal_error", 500);
    return say(202, { ...accepted.json, replayed: isReplay });
  });
  return is;
}

async function runOf(seed: number): Promise<void> {
  const random = numbers(seed);
  const api = ledger(random);
  let now = Date.parse(STARTS);
  vi.setSystemTime(now);
  const pass = (ms: number) => {
    now += ms;
    vi.setSystemTime(now);
  };
  /** The last counts a press gave; null while a press or a delete was cut short, so either may stand. */
  const gave = { last: null as Counts | null };
  const said = () => (api.back === null ? null : new Date(api.back).toISOString());
  const press = async (counts: Counts) => {
    gave.last = null;
    await give(counts, said());
    gave.last = counts;
  };
  const opened = async () => (await lastCounts(VISIT)).last;
  const again = () => goesAgain(api.glue === "deleted" ? ["tape"] : ["tape", "glue"]);
  const moves: (() => Promise<unknown>)[] = [
    () => press(tape(1 + Math.floor(random() * 4))),
    () => press(tape(1 + Math.floor(random() * 4))),
    () => press((api.glue === "deleted" ? tape : withGlue)(1 + Math.floor(random() * 4))),
    async () => {
      if (api.glue === "offered") await press(withGlue(1 + Math.floor(random() * 4)));
      if (api.glue === "offered") api.glue = "deleted";
    },
    async () => {
      const there = await again();
      if (there !== null) await press(there);
    },
    replay,
    replay,
    () => sendAgain(VISIT),
    async () => {
      reached.deleted += 1;
      const was = gave.last;
      gave.last = null;
      await deleteWork(VISIT);
      gave.last = JSON.stringify(await opened()) === JSON.stringify(was) ? was : null;
    },
    () => {
      api.closed ??= now;
      return Promise.resolve();
    },
    () => {
      if (api.closed !== null && api.taken !== null) {
        reached["sent back"] += 1;
        api.back = now;
      }
      return Promise.resolve();
    },
  ];
  const quiet = async () => {
    for (let turn = 0; turn < 3; turn += 1) {
      await replay().catch(() => undefined);
      await deliverCounts().catch(() => undefined);
    }
  };

  for (let step = 0; step < MOVES; step += 1) {
    pass([1_000, 10 * 60_000, 2 * HOUR, 25 * HOUR][Math.floor(random() ** 2 * 4)] ?? 0);
    const picked = Array.from({ length: random() < 0.3 ? 2 : 1 }, () => moves[Math.floor(random() * moves.length)]);
    // The app killed: from one of its next writes on, the phone keeps nothing until it is opened again.
    let left = random() < 0.3 ? Math.floor(random() * 5) : Infinity;
    if (left !== Infinity) {
      reached.killed += 1;
      phone.refuses = () => (left-- > 0 ? null : new Error("killed"));
    }
    await Promise.allSettled(picked.map((move) => (move === undefined ? Promise.resolve() : move())));
    if (picked.length > 1) gave.last = null;
    if (left !== Infinity) {
      await quiet();
      phone.refuses = null;
      await deliverCounts();
    }
    // The visit's step opens on the last counts given, at any time.
    if (gave.last !== null) expect(await opened()).toEqual(gave.last);
  }

  // Signal comes back and stays.
  api.calm = true;
  pass(25 * HOUR);
  await quiet();
  const held = await steps();
  const { given, sent } = (await visit()) ?? {};
  if (held.some((event) => event.state !== "waiting")) reached.stopped += 1;
  else {
    expect(held).toEqual([]);
    expect(given).toBeUndefined();
    if (sent !== undefined && sent.unsure !== true) expect(sent.body).toEqual(api.taken);
  }
  const there = await opened();
  if (gave.last !== null) expect(there).toEqual(gave.last);
  if (there === null) return;
  // Opened, and Next pressed with nothing changed, once ops have sent the step back where the visit has closed.
  if (api.closed !== null) api.back = now;
  pass(1_000);
  await press((await again()) ?? there);
  await quiet();
  // Counts whose item was deleted since are refused once, which says so; the press after it lands.
  if ((await steps()).some((event) => event.fields.includes("items"))) await press((await again()) ?? there);
  await quiet();
  expect(api.taken).toEqual(await opened());
  expect(api.taken?.items).toEqual(
    api.glue === "deleted" ? there.items.filter((item) => !("code" in item && item.code === "glue")) : there.items,
  );
  expect(await steps()).toEqual([]);
}

describe("counts through seeded runs of presses, rounds, deletes, send-backs and an app killed between writes", () => {
  it("end as the last landed, or open the step on them and go at its next press", async () => {
    await throughSeeds(SEEDS, runOf, reached);
  }, 60_000);
});
