// A visit's counts while ops change what its open step offers (apps/tech/src/store/counts.ts): whatever is retired, deleted
// or expected meanwhile, and whether or not the API names the items it refuses, the kit ends at what was said was used.

import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { byCode, type Counts, countsOn } from "../../../apps/tech/src/store/counts.ts";
import { deleteWork, deliverCounts, giveCounts, lastCounts } from "../../../apps/tech/src/store/deliver-counts.ts";
import { events, replay } from "../../../apps/tech/src/store/outbox.ts";
import { HOUR, numbers, throughSeeds } from "./tech-counts-fixtures.ts";
import { accepted } from "./tech-outbox-replay-fixtures.ts";

const VISIT = "visit-a";
const STARTS = "2030-09-19T04:00:00.000Z";
const steps = async () => (await events()).filter((event) => event.kind === "consumables");

beforeEach(() => {
  vi.stubGlobal("document", { visibilityState: "hidden", querySelector: () => null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const CARD_SEEDS = 400;

/** What the runs over a changing card reached. */
const met = { named: 0, unnamed: 0, "card read again": 0, "work deleted": 0, "typed item gone": 0, "retired sent": 0 };

/** The kit of a visit whose items ops retire, delete and expect more or less of while its step stands open. */
function catalogue(random: () => number, names: boolean) {
  const upTo = (most: number) => Math.floor(random() * (most + 1));
  const items = new Map(["tape", "glue", "dye", "wax"].map((code) => [code, { stands: "offered", expected: upTo(2) }]));
  const recorded = new Set<string>();
  /** Every item the API recorded, and those of them the phone was told of. */
  const landed = { ever: new Set<string>(), told: new Set<string>() };
  const is = { calm: false, taken: new Map<string, number>() };
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    const say = (status: number, json: unknown) => Promise.resolve(Response.json(json, { status }));
    const luck = is.calm ? 1 : random();
    if (!url.endsWith("/consumables") || luck < 0.15) return Promise.reject(new TypeError("Failed to fetch"));
    const id = String(new Headers(init.headers).get("X-Client-Event-Id"));
    const isReplay = recorded.has(id);
    const counts = byCode(JSON.parse(init.body as string) as Counts);
    const unknown = [...counts.keys()].filter((code) => items.get(code)?.stands === "deleted");
    if (unknown.length > 0) {
      met[names ? "named" : "unnamed"] += 1;
      const fields = ["items", ...(names ? unknown.map((code) => `items.${code}`) : [])];
      return say(400, { error: { code: "invalid_request", request_id: "r", fields } });
    }
    if (!isReplay) {
      recorded.add(id);
      is.taken = new Map(counts);
      for (const code of counts.keys()) landed.ever.add(code);
      if ([...counts.keys()].some((code) => items.get(code)?.stands === "retired")) met["retired sent"] += 1;
    }
    if (luck < 0.3) return Promise.reject(new TypeError("Failed to fetch"));
    for (const code of counts.keys()) landed.told.add(code);
    return say(202, { ...accepted.json, replayed: isReplay });
  });
  const card = () => [...items].flatMap(([code, each]) => (each.stands === "offered" ? [{ code, ...each }] : []));
  const change = () => {
    const [code, item] = [...items][upTo(items.size - 1)] ?? ["", { stands: "", expected: 0 }];
    const luck = random();
    if (luck < 0.4) item.expected = upTo(2);
    else if (luck < 0.7 || landed.ever.has(code)) item.stands = item.stands === "deleted" ? "deleted" : "retired";
    else item.stands = "deleted";
  };
  return { is, card, change, upTo, landed, isDeleted: (code: string) => items.get(code)?.stands === "deleted" };
}

async function cardRunOf(seed: number): Promise<void> {
  const random = numbers(seed);
  const names = seed % 2 === 0;
  const { is, card, change, upTo, landed, isDeleted } = catalogue(random, names);
  let now = Date.parse(STARTS);
  /** What the technician last said was used of each item: at first what the card expects, then only what they change. */
  const used = { said: null as ReadonlyMap<string, number> | null };
  const later = async (work: () => Promise<unknown>) => {
    now += [1_000, 10 * 60_000, 2 * HOUR][upTo(2)] ?? 0;
    vi.setSystemTime(now);
    await work();
  };
  const quiet = async () => {
    for (let turn = 0; turn < 3; turn += 1) {
      await replay();
      await deliverCounts();
    }
  };
  const isRefused = async () => (await steps()).find((event) => event.state === "refused")?.id;

  /** The step opened, so many things done with it open, and Next pressed. */
  const session = async (things: number) => {
    const typed = new Map<string, number>();
    let [kept, refused, offered] = [await lastCounts(VISIT), await isRefused(), card()];
    for (let thing = 0; thing < things; thing += 1) {
      await later(async () => {
        const luck = random();
        const code = offered[upTo(offered.length - 1)]?.code;
        if (luck < 0.35 && code !== undefined) typed.set(code, upTo(3));
        else if (luck < 0.6) {
          change();
          offered = card();
          met["card read again"] += 1;
          if ([...typed.keys()].some((each) => !offered.some((item) => item.code === each)))
            met["typed item gone"] += 1;
        } else if (luck < 0.7) change();
        else if (luck < 0.85) await replay();
        else {
          met["work deleted"] += 1;
          await deleteWork(VISIT);
        }
      });
      if ((await isRefused()) !== refused) [kept, refused] = [await lastCounts(VISIT), await isRefused()];
    }
    const expected = offered.filter((each) => each.expected > 0);
    used.said = new Map([...(used.said ?? expected.map((each) => [each.code, each.expected] as const)), ...typed]);
    const { items } = countsOn(offered, kept, typed);
    await giveCounts(VISIT, {
      body: { items },
      starts_at: STARTS,
      again: null,
      expected: expected.map((each) => each.code),
    });
  };

  for (let press = 0; press < 4; press += 1) {
    await session(upTo(4));
    if (random() < 0.6) await later(quiet);
  }

  // Signal comes back and stays: at worst one press is refused, and the next one lands.
  is.calm = true;
  now += 25 * HOUR;
  for (let press = 0; press < 2; press += 1) {
    await later(quiet);
    await session(0);
  }
  await later(quiet);
  expect(await steps()).toEqual([]);
  const last = [...(used.said ?? [])].filter(([code, count]) => count > 0 && !isDeleted(code));
  // An API that names no item leaves a retired one in doubt until the phone has heard that it landed.
  const sure = last.filter(([code]) => names || is.taken.has(code) || landed.told.has(code));
  expect(Object.fromEntries(is.taken)).toEqual(Object.fromEntries(sure));
}

it("ends the kit at what was said was used, through a card read again, a delete and a refusal at every step", async () => {
  await throughSeeds(CARD_SEEDS, cardRunOf, met);
}, 60_000);
