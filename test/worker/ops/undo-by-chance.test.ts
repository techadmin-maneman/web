// What is taken off and put back in any order (docs/decisions/0478-what-is-taken-off-is-put-back.md, item 8): seeded acts on
// each of the six things that answer what they took, one to three at once, days passing between them. An Undo sends only
// what some removal answered, however old and however often. After every step what stands, every answer and every entry are
// those of the rule, worked out beside it in memory for one order of the acts at once. A failure names its seed.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { markDatabase, NOW } from "../helpers.ts";
import { working } from "../job-fixtures.ts";

const SEEDS = [...Array(8).keys()];
const STEPS = 18;
const HOURS = 3_600_000;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed + 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** What stands, by name: a price's days with their amounts, or the one day or time something went, under "off". */
type Stands = Readonly<Record<string, string | number>>;
type Undo = Readonly<Record<string, unknown>>;
type Act =
  | { readonly act: "off"; readonly day: string }
  | { readonly act: "on" }
  | { readonly act: "set"; readonly day: string; readonly amount: number }
  | { readonly act: "back"; readonly undo: Undo };
interface Made {
  readonly stands: Stands;
  readonly ok: boolean;
  /** What a removal took; null for none, and for any other act. */
  readonly undo: Undo | null;
  readonly entries: number;
}

const without = (stands: Stands, day: string): Stands =>
  Object.fromEntries(Object.entries(stands).filter(([each]) => each !== day));
const nothing = (stands: Stands, ok: boolean): Made => ({ stands, ok, undo: null, entries: 0 });

/** What goes from a day, or at a time: one name at most. */
function dated(stands: Stands, one: Act): Made {
  const was = stands.off ?? null;
  if (one.act === "off") {
    if (was === one.day) return nothing(stands, true);
    return { stands: { off: one.day }, ok: true, undo: { from: one.day, was }, entries: 1 };
  }
  if (one.act === "on") return { ...nothing({}, true), entries: was === null ? 0 : 1 };
  if (one.act !== "back") throw new Error("no such act");
  const { undo } = one;
  if (was === undo.from) {
    return { ...nothing(typeof undo.was === "string" ? { off: undo.was } : {}, true), entries: 1 };
  }
  return nothing(stands, was === undo.was);
}
/** The same, but that one already off is not taken off again. */
const paused = (stands: Stands, one: Act): Made =>
  one.act === "off" && stands.off !== undefined ? nothing(stands, true) : dated(stands, one);

/** The same, but that one on sale is not sold again, nor one already gone by today given another day. */
function sold(stands: Stands, one: Act, today: string): Made {
  const isRefused = one.act === "on" ? stands.off === undefined : one.act === "off" && String(stands.off) <= today;
  return isRefused ? nothing(stands, false) : dated(stands, one);
}

/** A price's days: each goes on until the next. */
function priced(stands: Stands, one: Act, today: string): Made {
  const before = (day: string) =>
    Object.keys(stands)
      .filter((each) => each < day)
      .sort()
      .at(-1) ?? null;
  if (one.act === "set") return { ...nothing({ ...stands, [one.day]: one.amount }, true), entries: 1 };
  if (one.act === "off") {
    const amount = stands[one.day];
    if (amount === undefined || one.day <= today) return nothing(stands, false);
    const undo = { ...PRICE, valid_from: one.day, amount, before: before(one.day) };
    return { stands: without(stands, one.day), ok: true, undo, entries: 1 };
  }
  if (one.act !== "back") throw new Error("no such act");
  const { valid_from: day, amount } = one.undo as { valid_from: string; amount: number };
  if (stands[day] !== undefined) return nothing(stands, stands[day] === amount);
  if (day <= today || before(day) !== one.undo.before) return nothing(stands, false);
  return { ...nothing({ ...stands, [day]: amount }, true), entries: 1 };
}

type Call = readonly [path: string, body?: unknown, method?: "POST" | "DELETE"];
interface Thing {
  readonly rule: (stands: Stands, one: Act, today: string) => Made;
  readonly reads: string;
  readonly call: (one: Act) => Call;
  /** The actions its entries bear, and those of what it was made with. */
  readonly entries: readonly string[];
}

const PRICE = { item: "service", tier: "standard", gst_percent: 5 };
const CITY = "/api/cities/Mumbai/prices";
const daysOf = (table: string) =>
  `SELECT valid_from AS name, amount_paise AS value FROM ${table} WHERE item = 'service' AND tier = 'standard'`;
const goneFrom = (column: string, table: string, which: string) =>
  `SELECT 'off' AS name, ${column} AS value FROM ${table} WHERE ${which} AND ${column} IS NOT NULL`;

const thingsOf = (supplier: string, partner: string): Readonly<Record<string, Thing>> => ({
  "a hair patch": {
    rule: dated,
    reads: goneFrom("retired_date", "consumables", "code = 'solvent'"),
    call: (one) =>
      one.act === "off"
        ? ["/api/consumables/solvent/retire", { from: one.day }]
        : ["/api/consumables/solvent/restore", one.act === "back" ? { undo: one.undo } : {}],
    entries: ["consumable.retire", "consumable.restore"],
  },
  "a package": {
    rule: sold,
    reads: goneFrom("retired_date", "services", "kind = 'first_fit' AND tier = 'standard'"),
    call: (one) =>
      one.act === "off"
        ? ["/api/packages/standard/retire", { from: one.day }]
        : ["/api/packages/standard/restore", one.act === "back" ? { undo: one.undo } : {}],
    entries: ["service.retire", "service.restore"],
  },
  "a partner": {
    rule: paused,
    reads: goneFrom("paused_at", "referral_channels", "1 = 1"),
    call: (one) => [
      `/api/referral-channels/${partner}/pause`,
      { paused: one.act === "off", ...(one.act === "back" ? { undo: one.undo } : {}) },
    ],
    entries: ["channel.pause", "channel.resume"],
  },
  "a supplier": {
    rule: paused,
    reads: goneFrom("retired_at", "suppliers", "1 = 1"),
    call: (one) => [
      `/api/suppliers/${supplier}/${one.act === "off" ? "retire" : "restore"}`,
      one.act === "back" ? { undo: one.undo } : {},
    ],
    entries: ["supplier.retire", "supplier.restore"],
  },
  "a price of the book": {
    rule: priced,
    reads: daysOf("price_book"),
    call: (one) => {
      if (one.act === "off") {
        return ["/api/prices/withdraw", { item: PRICE.item, tier: PRICE.tier, valid_from: one.day }];
      }
      if (one.act === "back") return ["/api/prices", one.undo];
      return ["/api/prices", one.act === "set" ? { ...PRICE, valid_from: one.day, amount: one.amount } : {}];
    },
    entries: ["price.withdraw", "price.set"],
  },
  "a city's price": {
    rule: priced,
    reads: `${daysOf("city_prices")} AND city = 'Mumbai'`,
    call: (one) => {
      if (one.act === "off") return [`${CITY}/withdraw`, { item: PRICE.item, tier: PRICE.tier, valid_from: one.day }];
      if (one.act === "back") return [CITY, one.undo];
      return [CITY, one.act === "set" ? { ...PRICE, valid_from: one.day, amount: one.amount } : {}];
    },
    entries: ["city_price.withdraw", "city_price.set"],
  },
});

const ordersOf = <T>(all: readonly T[]): (readonly T[])[] =>
  all.length < 2
    ? [all]
    : all.flatMap((one, at) => ordersOf(all.filter((_, other) => other !== at)).map((rest) => [one, ...rest]));

const reached = { undone: 0, "already back": 0, refused: 0, "took nothing": 0 };

it.each(SEEDS)("stands as the rule has it, whatever comes with what (seed %i)", async (seed) => {
  const next = numbers(seed);
  const oneOf = <T>(all: readonly T[]): T | undefined => all[Math.floor(next() * all.length)];
  await markDatabase();
  let now = NOW;
  const job = await working("service", { now: () => now });
  const send = async ([path, body, method]: Call) => {
    const answer = await job.opsPost(path, body, method);
    return { ok: answer.ok, status: answer.status, body: await answer.json<Record<string, unknown>>() };
  };
  // Each price to come is one this run set, at the one rate it sets.
  await env.DB.prepare("DELETE FROM price_book WHERE item = 'service' AND valid_from > '2026-09-21'").run();
  await send(["/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 }]);
  const made = await send([
    "/api/suppliers",
    {
      ...{ name: "Lumina Hair Co", gstin: null, country: "CN", currency: "USD", contact_name: null },
      ...{ contact_phone: null, contact_email: null, payment_terms_days: 30, warranty_days: 90 },
    },
  ]);
  const terms = { name: "Looks Salon", friend_visits: 2, valid_days: 180, commission: 150_000, discount_code: null };
  const added = await send(["/api/referral-channels", terms]);
  const idOf = (list: unknown) => (list as { id: string }[])[0]?.id ?? "";
  const things = thingsOf(idOf(made.body.suppliers), idOf(added.body.channels));

  const standsOf = async (thing: Thing): Promise<Stands> => {
    const { results } = await env.DB.prepare(thing.reads).all<{ name: string; value: string | number }>();
    return Object.fromEntries(results.map(({ name, value }) => [name, value]));
  };
  const entriesOf = async (thing: Thing) =>
    (await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action IN (?1, ?2)")
      .bind(...thing.entries)
      .first<number>("n")) ?? 0;

  for (const [what, thing] of Object.entries(things)) {
    now = NOW;
    const undos: Undo[] = [];
    let stands = await standsOf(thing);
    for (let step = 0; step < STEPS; step += 1) {
      now = new Date(NOW.getTime() + step * 7 * HOURS);
      const dayOn = (days: number) =>
        new Date(now.getTime() + 5.5 * HOURS + days * 24 * HOURS).toISOString().slice(0, 10);
      const today = dayOn(0);
      const anAct = (): Act => {
        const undo = oneOf(undos.slice(-4));
        if (undo !== undefined && next() < 0.45) return { act: "back", undo };
        const day = thing.rule === paused ? now.toISOString() : dayOn(oneOf([1, 2, 3]) ?? 1);
        if (next() < 0.6) return { act: "off", day };
        return thing.rule === priced
          ? { act: "set", day, amount: 100_000 * (1 + Math.floor(next() * 4)) }
          : { act: "on" };
      };
      const several = Array.from({ length: oneOf([1, 1, 2, 3]) ?? 1 }, anAct);
      // A package sold again without an Undo is read before it is written, so it goes alone.
      const alone = thing.rule === sold ? several.find(({ act }) => act === "on") : undefined;
      const acts = alone === undefined ? several : [alone];
      const before = await entriesOf(thing);
      const answers = await Promise.all(acts.map((one) => send(thing.call(one))));
      const undoOf = ({ ok, body }: (typeof answers)[number]) =>
        ok ? ((body.undo as Undo | undefined) ?? null) : null;
      const kept = {
        stands: await standsOf(thing),
        entries: (await entriesOf(thing)) - before,
        became: answers.map((each) => ({ ok: each.ok, undo: undoOf(each) })),
      };
      const due = ordersOf(acts).map((order) => {
        let now_ = stands;
        let entries = 0;
        const became = new Map<Act, { ok: boolean; undo: Undo | null }>();
        for (const one of order) {
          const after = thing.rule(now_, one, today);
          now_ = after.stands;
          entries += after.entries;
          became.set(one, { ok: after.ok, undo: after.undo });
        }
        return { stands: now_, entries, became: acts.map((one) => became.get(one)) };
      });
      const at = `seed ${String(seed)}, ${what}, step ${String(step)}, ${today}: ${JSON.stringify({ stands, acts })}`;
      expect(due, at).toContainEqual(kept);
      acts.forEach((one, each) => {
        const answer = kept.became[each];
        if (one.act === "off" && answer?.undo === null) reached["took nothing"] += 1;
        if (one.act !== "back") return;
        if (answer?.ok !== true) reached.refused += 1;
        else if (kept.entries === 0) reached["already back"] += 1;
        else reached.undone += 1;
      });
      undos.push(...kept.became.flatMap(({ undo }) => (undo === null ? [] : [undo])));
      ({ stands } = kept);
    }
  }
});

it("reached each end, many times", () => {
  expect(Math.min(...Object.values(reached)), JSON.stringify(reached)).toBeGreaterThan(20);
});
