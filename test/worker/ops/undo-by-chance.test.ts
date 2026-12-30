// What is taken off and put back in any order (docs/decisions/0478-what-is-taken-off-is-put-back.md, item 8): seeded acts on
// each of ten things that answer what they took, one to three at once, days passing between them. An Undo sends only
// what some removal answered, however old and however often. After every step what stands, every answer and every entry are
// those of the rule, worked out beside it in memory for one order of the acts at once. A failure names its seed.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { markDatabase, NOW } from "../basics.ts";
import { writeRow } from "../fixtures/rows.ts";
import { PERSON, working } from "../job-fixtures.ts";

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

/**
 * What stands, by name: a price's days with their amounts, the one day or time something went, under "off", or what one
 * that is on holds, under "on".
 */
type Stands = Readonly<Record<string, string | number>>;
type Undo = Readonly<Record<string, unknown>>;
type Act =
  | { readonly act: "off"; readonly day: string }
  | { readonly act: "on" }
  | { readonly act: "set"; readonly day: string; readonly amount: string | number }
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

/** What is on or off, holding one value while on: `took` is what taking it off answers, by that value. */
const held =
  (rule: {
    /** Whether taking off what is off already is refused. */
    readonly refuses?: boolean;
    /** Whether setting it as it stands is logged. */
    readonly logsSame?: boolean;
    readonly took: (value: string | number) => Undo;
  }) =>
  (stands: Stands, one: Act): Made => {
    const was = stands.on;
    if (one.act === "off") {
      if (was === undefined) return nothing(stands, rule.refuses !== true);
      return { stands: {}, ok: true, undo: rule.took(was), entries: 1 };
    }
    if (one.act === "set") {
      return { ...nothing({ on: one.amount }, true), entries: was === one.amount && rule.logsSame !== true ? 0 : 1 };
    }
    if (one.act !== "back") throw new Error("no such act");
    const value = one.undo.value as string | number;
    return was === undefined ? { ...nothing({ on: value }, true), entries: 1 } : nothing(stands, was === value);
  };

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

/** Days closed, each with its reason: one removal takes three days' run, whatever of it is closed. */
function closed(stands: Stands, one: Act, today: string): Made {
  if (one.act === "set") return { ...nothing({ ...stands, [one.day]: one.amount }, true), entries: 1 };
  if (one.act === "off") {
    const gone = Object.keys(stands)
      .filter((day) => day >= one.day && day <= runTo(one.day))
      .sort();
    if (gone.length === 0) return nothing(stands, false);
    const days = gone.map((date) => ({ date, reason: stands[date] }));
    return { stands: gone.reduce(without, stands), ok: true, undo: { from: one.day, city: null, days }, entries: 1 };
  }
  if (one.act !== "back") throw new Error("no such act");
  const toCome = (one.undo.days as { date: string; reason: string }[]).filter(({ date }) => date >= today);
  const open = toCome.filter(({ date }) => stands[date] === undefined);
  if (open.length === 0)
    return nothing(
      stands,
      toCome.some(({ date, reason }) => stands[date] === reason),
    );
  const back = Object.fromEntries(open.map(({ date, reason }) => [date, reason]));
  return { ...nothing({ ...stands, ...back }, true), entries: 1 };
}
const runTo = (day: string) => new Date(Date.parse(day) + 48 * HOURS).toISOString().slice(0, 10);

type Call = readonly [path: string, body?: unknown, method?: "POST" | "DELETE"];
interface Thing {
  readonly rule: (stands: Stands, one: Act, today: string) => Made;
  readonly reads: string;
  readonly call: (one: Act) => Call;
  /** What it may be set to; none for one only taken off and put back, and for a price, whose days are drawn. */
  readonly values?: readonly (string | number)[];
  /** What a removal answers as its Undo, with the value it held where that is not in it by the name `value`. */
  readonly undone?: (body: Undo) => Undo | undefined;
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
  "closed days": {
    rule: closed,
    reads: "SELECT date AS name, reason AS value FROM visit_blackouts",
    call: (one) => {
      if (one.act === "back") return ["/api/blackouts/restore", { undo: one.undo }];
      if (one.act === "off") return ["/api/blackouts/remove", { from: one.day, to: runTo(one.day) }];
      const [from, reason] = one.act === "set" ? [one.day, one.amount] : ["", ""];
      return ["/api/blackouts", { from, to: from, reason }];
    },
    values: ["Diwali", "Rain"],
    entries: ["blackout.remove", "blackout.add"],
  },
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

const LINKS = ["6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c21", "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c22"] as const;
const ITEM = {
  ...{ consumable_code: "solvent", their_code: null, gst_percent: 18, pack_size: 12, minimum_order: 24 },
  lead_time_days: 21,
};
const PRICED_FOR = { sku: "ml", sku_size: 1, currency: "USD" };

/** Those that hold one value while they are on, what each sends beside it kept out of the rule. */
const heldThings = (supplier: string, room: string): Readonly<Record<string, Thing>> => ({
  "a client's link tag": {
    rule: held({ refuses: true, took: (value) => ({ value }) }),
    reads: `SELECT 'on' AS name, tagged_link_id AS value FROM person_attribution WHERE tagged_link_id IS NOT NULL`,
    call: (one) => {
      const path = `/api/clients/${PERSON}/link-tag`;
      if (one.act === "off") return [`${path}/take-off`];
      if (one.act === "back") return [path, { link_id: one.undo.value, taken_off: true }];
      return [path, { link_id: one.act === "set" ? one.amount : "" }];
    },
    values: LINKS,
    undone: ({ undo }) => (undo === undefined ? undefined : { value: (undo as { link_id: string }).link_id }),
    entries: ["client.link_tag", "client.link_untag"],
  },
  "a stock place": {
    rule: held({ took: (value) => ({ value }) }),
    reads: `SELECT 'on' AS name, 1 AS value FROM stock_places WHERE active = 1 AND id = '${room}'`,
    call: (one) => [`/api/stock/places/${room}`, { active: one.act !== "off" }],
    values: [1],
    undone: ({ undo }) => (undo === true ? { value: 1 } : undefined),
    entries: ["stock.place_change", "stock.place_change"],
  },
  "a supplier's item": {
    rule: held({ logsSame: true, took: (value) => ({ value }) }),
    reads: "SELECT 'on' AS name, unit_price AS value FROM supplier_items",
    call: (one) => {
      const path = `/api/suppliers/${supplier}/items`;
      if (one.act === "off") return [`${path}/solvent/remove`];
      if (one.act === "back") return [path, { ...ITEM, unit_price: one.undo.value, priced_for: PRICED_FOR }];
      return [path, { ...ITEM, unit_price: one.act === "set" ? one.amount : 0 }];
    },
    values: [1200, 1300],
    undone: ({ undo_item: item }) => {
      if (item === undefined) return undefined;
      const { unit_price: value, ...rest } = item as Record<string, unknown>;
      expect(rest).toEqual({ ...ITEM, priced_for: PRICED_FOR });
      return { value };
    },
    entries: ["supplier.item_remove", "supplier.item_set"],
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
    const said = answer.status === 204 ? {} : await answer.json<Record<string, unknown>>();
    return { ok: answer.ok, status: answer.status, body: said };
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
  for (const id of LINKS)
    await writeRow(
      "campaign_links",
      { kind: "society", utm_source: "society", utm_medium: "offline", utm_campaign: "stall" },
      { id, name: id, slug: id.slice(-6), code: id.slice(-6), created_by: "growth", created_at: NOW.toISOString() },
    );
  const placed = await send([
    "/api/stock/places",
    { kind: "stockroom", name: "Gurgaon stockroom", parent_id: "central", city: "Gurgaon" },
  ]);
  const room = (placed.body.places as { id: string; kind: string }[]).find(({ kind }) => kind === "stockroom");
  const things = {
    ...thingsOf(idOf(made.body.suppliers), idOf(added.body.channels)),
    ...heldThings(idOf(made.body.suppliers), room?.id ?? ""),
  };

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
        if (thing.values !== undefined) return { act: "set", day, amount: oneOf(thing.values) ?? "" };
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
        ok ? ((thing.undone ?? (({ undo }) => undo as Undo | undefined))(body) ?? null) : null;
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
