// What is taken off in the console, and put back by its Undo (src/domain/platform/put-back.ts,
// docs/decisions/0478-what-is-taken-off-is-put-back.md). Each removal answers what it took, whatever the page had read, and
// its Undo sends that back untouched: it goes back just so, once, and never over what a colleague has done since. NOW is
// Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, NOW } from "../basics.ts";
import { writeRow } from "../fixtures/rows.ts";
import { PERSON, working, type Working } from "../job-fixtures.ts";

let job: Working;
let now: Date;
let supplier: string;
let partner: string;
let hub: string;
let room: string;

type Body = Record<string, unknown>;
const send = async (path: string, body?: unknown, method: "POST" | "PATCH" | "DELETE" = "POST") => {
  const answer = await job.opsPost(path, body, method);
  return { status: answer.status, body: answer.status === 204 ? {} : await answer.json<Body>() };
};
const minutes = (on: number) => {
  now = new Date(NOW.getTime() + on * 60_000);
};
const rowOf = (sql: string, ...binds: string[]) =>
  env.DB.prepare(sql)
    .bind(...binds)
    .first();

/** A thing that can be taken off. */
interface Thing {
  /** As the database has it, but for who changed it last and when. */
  readonly stands: () => Promise<unknown>;
  /** Taken off, answering what its Undo sends back; undefined where it was off already. */
  readonly takeOff: () => Promise<unknown>;
  readonly putBack: (undo: unknown) => Promise<{ status: number; body: Body }>;
  /** What a colleague makes of it once it is off, so that it can no longer go back. */
  readonly changed: () => Promise<unknown>;
  /** What its Undo is then told, where that is not that it has been changed since. */
  readonly late?: readonly [status: number, code: string];
  /** The actions its two entries bear, with what `active` became where one action does both. */
  readonly entries: readonly [off: string, back: string];
}

const ITEM = {
  consumable_code: "solvent",
  their_code: "SV-500",
  unit_price: 1250,
  gst_percent: 18,
  pack_size: 12,
  minimum_order: 24,
  lead_time_days: 21,
};

/** Two links a client may be tagged to, the first of them theirs. */
const LINKS = ["6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c21", "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c22"] as const;
const TAG = `/api/clients/${PERSON}/link-tag`;

/** An act that answers with no body, read as the others are. */
const bare = async (sent: ReturnType<typeof send>) => {
  const answer = await sent;
  return { ...answer, status: answer.status === 204 ? 200 : answer.status };
};

/** Days closed in every city and in one alone, for two reasons, and a change of the day's hours still to come. */
const CLOSED = { from: "2026-10-20", to: "2026-10-22" };
const TIMES = {
  applies_from: "2026-11-06",
  unit_starts: ["09:30", "11:00", "12:30", "14:00", "15:30", "17:00", "18:30", "20:00"],
  day_end: "21:30",
};
const closed = (city: string | null): Thing => {
  const table = city === null ? "visit_blackouts" : "city_blackouts";
  const period = { ...CLOSED, ...(city === null ? {} : { city }) };
  return {
    stands: () => rowOf(`SELECT json_group_array(date || ' ' || reason ORDER BY date) AS days FROM ${table}`),
    takeOff: async () => (await send("/api/blackouts/remove", period)).body.undo,
    putBack: (undo) => send("/api/blackouts/restore", { undo }),
    changed: () => send("/api/blackouts", { ...period, reason: "Rain" }),
    entries: ["blackout.remove", "blackout.add"],
  };
};

const THINGS: Record<string, Thing> = {
  "closed days reopened": closed(null),
  "closed days in one city reopened": closed("Mumbai"),
  "a change of hours withdrawn": {
    stands: () => rowOf("SELECT applies_from, unit_starts, day_end FROM slot_times"),
    takeOff: async () => (await send("/api/slot-times/withdraw", { applies_from: TIMES.applies_from })).body.undo,
    putBack: async (undo) => {
      const answer = await send("/api/slot-times", undo);
      return { ...answer, status: answer.status === 201 ? 200 : answer.status };
    },
    changed: () => send("/api/slot-times", { ...TIMES, day_end: "21:45" }),
    entries: ["slot_times.withdraw", "slot_times.set"],
  },
  "a stock place closed": {
    stands: () => rowOf("SELECT name, parent_id, active, delivery_address FROM stock_places WHERE id = ?1", room),
    takeOff: async () => (await send(`/api/stock/places/${room}`, { active: false })).body.undo,
    putBack: (undo) => send(`/api/stock/places/${room}`, { active: undo }),
    changed: () => send(`/api/stock/places/${hub}`, { active: false }),
    late: [400, "invalid_request"],
    entries: ["stock.place_change 0", "stock.place_change 1"],
  },
  "a client's link tag taken off": {
    stands: () => rowOf("SELECT tagged_link_id, tagged_channel FROM person_attribution WHERE person_id = ?1", PERSON),
    takeOff: async () => (await send(`${TAG}/take-off`)).body.undo,
    putBack: (undo) => bare(send(TAG, undo)),
    changed: () => send(TAG, { link_id: LINKS[1] }),
    entries: ["client.link_untag", "client.link_tag"],
  },
  "a hair patch retired": {
    stands: () => rowOf("SELECT retired_date FROM consumables WHERE code = 'solvent'"),
    takeOff: async () => (await send("/api/consumables/solvent/retire", { from: "2026-09-22" })).body.undo,
    putBack: (undo) => send("/api/consumables/solvent/restore", { undo }),
    changed: () => send("/api/consumables/solvent/retire", { from: "2026-10-05" }),
    entries: ["consumable.retire", "consumable.restore"],
  },
  "a package retired": {
    stands: () => rowOf("SELECT retired_date FROM services WHERE kind = 'first_fit' AND tier = 'standard'"),
    takeOff: async () => (await send("/api/packages/standard/retire", { from: "2026-09-22" })).body.undo,
    putBack: (undo) => send("/api/packages/standard/restore", { undo }),
    changed: () => send("/api/packages/standard/retire", { from: "2026-10-05" }),
    entries: ["service.retire", "service.restore"],
  },
  "a partner paused": {
    stands: () => rowOf("SELECT paused_at FROM referral_channels WHERE id = ?1", partner),
    takeOff: async () => (await send(`/api/referral-channels/${partner}/pause`, { paused: true })).body.undo,
    putBack: (undo) => send(`/api/referral-channels/${partner}/pause`, { paused: false, undo }),
    changed: async () => {
      await send(`/api/referral-channels/${partner}/pause`, { paused: false });
      minutes(5);
      await send(`/api/referral-channels/${partner}/pause`, { paused: true });
    },
    entries: ["channel.pause", "channel.resume"],
  },
  "a supplier retired": {
    stands: () => rowOf("SELECT retired_at FROM suppliers WHERE id = ?1", supplier),
    takeOff: async () => (await send(`/api/suppliers/${supplier}/retire`)).body.undo,
    putBack: (undo) => send(`/api/suppliers/${supplier}/restore`, { undo }),
    changed: async () => {
      await send(`/api/suppliers/${supplier}/restore`);
      minutes(5);
      await send(`/api/suppliers/${supplier}/retire`);
    },
    entries: ["supplier.retire", "supplier.restore"],
  },
  "a supplier's item taken off": {
    stands: () =>
      rowOf(
        `SELECT their_code, unit_price, gst_percent, pack_size, minimum_order, lead_time_days
           FROM supplier_items WHERE supplier_id = ?1 AND consumable_code = 'solvent'`,
        supplier,
      ),
    takeOff: async () => (await send(`/api/suppliers/${supplier}/items/solvent/remove`)).body.undo_item,
    putBack: (undo) => send(`/api/suppliers/${supplier}/items`, undo),
    changed: () => send(`/api/suppliers/${supplier}/items`, { ...ITEM, unit_price: 1300 }),
    entries: ["supplier.item_remove", "supplier.item_set"],
  },
};

/** A price from a day still to come, over one from a day before it. */
const PRICE = { item: "service", tier: "standard", amount: 300_000, gst_percent: 5, valid_from: "2026-10-10" };
const CITY = "/api/cities/Mumbai/prices";
const priceOf = (table: "price_book" | "city_prices") => () =>
  rowOf(
    `SELECT amount_ex_gst, gst_percent, amount_paise FROM ${table}
      WHERE item = 'service' AND tier = 'standard' AND valid_from = '2026-10-10'`,
  );
const PRICES: Record<string, Thing & { readonly between: () => Promise<unknown> }> = {
  "a price to come taken back": {
    stands: priceOf("price_book"),
    takeOff: async () =>
      (await send("/api/prices/withdraw", { item: "service", tier: "standard", valid_from: "2026-10-10" })).body.undo,
    putBack: (undo) => send("/api/prices", undo),
    changed: () => send("/api/prices", { ...PRICE, amount: 310_000 }),
    between: () => send("/api/prices", { ...PRICE, valid_from: "2026-10-05" }),
    entries: ["price.withdraw", "price.set"],
  },
  "a city's price to come taken back": {
    stands: priceOf("city_prices"),
    takeOff: async () =>
      (await send(`${CITY}/withdraw`, { item: "service", tier: "standard", valid_from: "2026-10-10" })).body.undo,
    putBack: async (undo) => {
      const answer = await send(CITY, undo);
      return { ...answer, status: answer.status === 201 ? 200 : answer.status };
    },
    changed: () => send(CITY, { ...PRICE, amount: 310_000 }),
    between: () => send(CITY, { ...PRICE, valid_from: "2026-10-05" }),
    entries: ["city_price.withdraw", "city_price.set"],
  },
};
Object.assign(THINGS, PRICES);

const entriesOf = async ({ entries }: Thing): Promise<number[]> =>
  Promise.all(
    entries.map(async (action) => {
      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM audit_log WHERE ?1 IN (action, action || ' ' || json_extract(detail, '$.active'))",
      )
        .bind(action)
        .first<{ n: number }>();
      return row?.n ?? 0;
    }),
  );
const codeOf = (answer: { body: Body }) => (answer.body.error as { code: string } | undefined)?.code;

beforeEach(async () => {
  await markDatabase();
  minutes(0);
  job = await working("service", { now: () => now });
  for (const id of LINKS)
    await writeRow(
      "campaign_links",
      { kind: "society", utm_source: "society", utm_medium: "offline", utm_campaign: "stall" },
      { id, name: id, slug: id.slice(-6), code: id.slice(-6), created_by: "growth", created_at: NOW.toISOString() },
    );
  await send(TAG, { link_id: LINKS[0] });
  await send("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  const suppliers = await send("/api/suppliers", {
    name: "Lumina Hair Co",
    gstin: null,
    country: "CN",
    currency: "USD",
    contact_name: "Wei Chen",
    contact_phone: "+8613800138000",
    contact_email: "orders@lumina.example",
    payment_terms_days: 30,
    warranty_days: 90,
  });
  supplier = (suppliers.body.suppliers as { id: string }[])[0]?.id ?? "";
  await send(`/api/suppliers/${supplier}/items`, ITEM);
  for (const path of ["/api/prices", CITY])
    for (const price of [{ ...PRICE, valid_from: "2026-09-25" }, PRICE]) await send(path, price);
  const addPlace = async (place: Record<string, string>) => {
    const { places } = (await send("/api/stock/places", place)).body as { places: { id: string; name: string }[] };
    return places.find(({ name }) => name === place.name)?.id ?? "";
  };
  hub = await addPlace({ kind: "hub", name: "North hub", parent_id: "central", zone: "NCR" });
  room = await addPlace({ kind: "stockroom", name: "Gurgaon stockroom", parent_id: hub, city: "Gurgaon" });
  for (const where of [{}, { city: "Mumbai" }]) {
    await send("/api/blackouts", { ...CLOSED, ...where, reason: "Diwali" });
    await send("/api/blackouts", { ...CLOSED, from: "2026-10-22", ...where, reason: "Staff training" });
  }
  await send("/api/slot-times", TIMES);
  const terms = { name: "Looks Salon", friend_visits: 2, valid_days: 180, commission: 150_000, discount_code: null };
  partner = ((await send("/api/referral-channels", terms)).body.channels as { id: string }[])[0]?.id ?? "";
});

describe.each(Object.entries(THINGS))("%s", (_, thing) => {
  it("goes back just as it was, once, however often its Undo is sent", async () => {
    const [was, [offs = 0, backs = 0]] = [await thing.stands(), await entriesOf(thing)];
    const undo = await thing.takeOff();
    expect(undo).toBeDefined();
    expect(await thing.stands()).not.toEqual(was);
    // Two at once, then one sent again.
    const both = await Promise.all([thing.putBack(undo), thing.putBack(undo)]);
    expect([...both, await thing.putBack(undo)].map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(await thing.stands()).toEqual(was);
    expect(await entriesOf(thing)).toEqual([offs + 1, backs + 1]);
  });

  it("is taken off once: by two at once, one is told it took nothing", async () => {
    const [offs = 0] = await entriesOf(thing);
    const undos = await Promise.all([thing.takeOff(), thing.takeOff()]);
    expect([...undos, await thing.takeOff()].filter((undo) => undo !== undefined)).toHaveLength(1);
    expect((await entriesOf(thing))[0]).toBe(offs + 1);
  });

  it("stays as a colleague has left it since", async () => {
    const undo = await thing.takeOff();
    await thing.changed();
    const [stands, entries] = [await thing.stands(), await entriesOf(thing)];
    const late = await thing.putBack(undo);
    expect([late.status, codeOf(late)]).toEqual(thing.late ?? [409, "not_changeable"]);
    expect(await thing.stands()).toEqual(stands);
    expect(await entriesOf(thing)).toEqual(entries);
  });
});

describe("a day of retirement set over another", () => {
  it.each(["a hair patch retired", "a package retired"])("goes back to that day, past by then: %s", async (name) => {
    const thing = THINGS[name];
    if (thing === undefined) throw new Error(name);
    await thing.changed();
    const was = await thing.stands();
    const undo = await thing.takeOff();
    expect(undo).toEqual({ from: "2026-09-22", was: "2026-10-05" });
    minutes(20 * 24 * 60);
    // A day nobody's retirement stood at is no Undo.
    expect((await thing.putBack({ from: "2026-09-22", was: "2026-09-01" })).status).toBe(409);
    expect((await thing.putBack(undo)).status).toBe(200);
    expect(await thing.stands()).toEqual(was);
  });
});

describe.each(Object.entries(PRICES))("%s", (_, thing) => {
  it("stays off where a day set between since would end where it begins, and goes back beside one set later", async () => {
    const undo = await thing.takeOff();
    await thing.between();
    expect(codeOf(await thing.putBack(undo))).toBe("not_changeable");
    // One set from a day between before it was taken back is what stands before it.
    await thing.changed();
    const was = await thing.stands();
    expect((await thing.putBack(await thing.takeOff())).status).toBe(200);
    expect(await thing.stands()).toEqual(was);
  });

  it("stays off once its day has come", async () => {
    const undo = await thing.takeOff();
    minutes(19 * 24 * 60);
    expect(codeOf(await thing.putBack(undo))).toBe("not_changeable");
    expect(await thing.stands()).toBeNull();
  });
});

describe.each([
  ["closed days reopened", null],
  ["closed days in one city reopened", "Mumbai"],
])("%s", (name, city) => {
  const thing = THINGS[name];
  if (thing === undefined) throw new Error(name);
  const where = city === null ? {} : { city };
  const daysNow = async () => JSON.parse(((await thing.stands()) as { days: string }).days) as string[];
  const putBackEntry = async () => {
    const row = await rowOf("SELECT detail FROM audit_log WHERE action = 'blackout.add' ORDER BY id DESC LIMIT 1");
    const { from, to, days, closed: named } = JSON.parse((row as { detail: string }).detail) as Record<string, string>;
    return { from, to, days, closed: JSON.parse(named ?? "[]") as string[] };
  };

  it("goes back but for a day a colleague closed since, which stays theirs", async () => {
    const undo = await thing.takeOff();
    await send("/api/blackouts", { from: "2026-10-21", to: "2026-10-21", reason: "Rain", ...where });
    expect((await thing.putBack(undo)).status).toBe(200);
    expect(await daysNow()).toEqual(["2026-10-20 Diwali", "2026-10-21 Rain", "2026-10-22 Staff training"]);
    expect((await thing.putBack(undo)).status).toBe(200);
    expect(await putBackEntry()).toEqual({
      from: "2026-10-20",
      to: "2026-10-22",
      days: 2,
      closed: ["2026-10-20", "2026-10-22"],
    });
  });

  it("names in its entry the days it closed, in whatever order they are sent, and none it did not", async () => {
    const undo = (await thing.takeOff()) as { days: { date: string; reason: string }[] };
    const days = [{ date: "2026-12-25", reason: "Diwali" }, ...undo.days].reverse();
    expect((await thing.putBack({ ...undo, days })).status).toBe(200);
    const closed = ["2026-10-20", "2026-10-21", "2026-10-22"];
    expect(await putBackEntry()).toEqual({ from: "2026-10-20", to: "2026-10-22", days: 3, closed });
  });

  it("leaves the days past by then open, and is refused once all of them are", async () => {
    const undo = await thing.takeOff();
    minutes(30 * 24 * 60);
    expect((await thing.putBack(undo)).status).toBe(200);
    expect(await daysNow()).toEqual(["2026-10-21 Diwali", "2026-10-22 Staff training"]);
    minutes(40 * 24 * 60);
    expect(codeOf(await thing.putBack(undo))).toBe("not_changeable");
  });

  it("closes no day a removal did not take, nor one taken elsewhere", async () => {
    const undo = (await thing.takeOff()) as { days: { date: string; reason: string }[] };
    const never = { ...undo, days: [{ date: "2026-10-25", reason: "Diwali" }] };
    expect(codeOf(await thing.putBack(never))).toBe("not_changeable");
    expect(codeOf(await thing.putBack({ ...undo, city: "Delhi" }))).toMatch(/not_changeable|not_found/);
    expect(await daysNow()).toEqual([]);
    // Those it took stand again, and the one beside them does not: that is not put back.
    await thing.putBack(undo);
    expect(codeOf(await thing.putBack({ ...undo, days: [...undo.days, ...never.days] }))).toBe("not_changeable");
  });
});

describe("closed days", () => {
  const thing = closed("Mumbai");

  it("stay open where their city has gone since", async () => {
    const undo = await thing.takeOff();
    expect(codeOf(await thing.putBack({ ...(undo as Body), city: "Nowhere" }))).toBe("not_found");
  });

  it("answer no Undo where a reason would be refused today", async () => {
    await env.DB.prepare("UPDATE city_blackouts SET reason = '=1' WHERE date = '2026-10-22'").run();
    const answer = await send("/api/blackouts/remove", { ...CLOSED, city: "Mumbai" });
    expect([answer.status, answer.body.undo]).toEqual([200, undefined]);
  });

  it("go back however long the run, past a month", async () => {
    await send("/api/blackouts", { from: "2026-12-01", to: "2026-12-31", reason: "Works" });
    await send("/api/blackouts", { from: "2027-01-01", to: "2027-01-10", reason: "Works" });
    const { undo } = (await send("/api/blackouts/remove", { from: "2026-12-01", to: "2027-01-10" })).body;
    expect((undo as { days: unknown[] }).days).toHaveLength(41);
    expect((await send("/api/blackouts/restore", { undo })).status).toBe(200);
  });
});

describe("a change of hours withdrawn", () => {
  const thing = THINGS["a change of hours withdrawn"];
  if (thing === undefined) throw new Error("none");

  it("goes back to a day nearer than a new change may be, and names the one before it", async () => {
    await send("/api/slot-times", { ...TIMES, applies_from: "2026-11-20" });
    const later = (await send("/api/slot-times/withdraw", { applies_from: "2026-11-20" })).body.undo;
    expect(later).toEqual({ ...TIMES, applies_from: "2026-11-20", before: "2026-11-06" });
    const undo = await thing.takeOff();
    expect(undo).toEqual({ ...TIMES, before: null });
    // The one before it has gone.
    expect(codeOf(await thing.putBack(later))).toBe("not_changeable");
    minutes(20 * 24 * 60);
    expect((await send("/api/slot-times", TIMES)).status).toBe(409);
    expect((await thing.putBack(undo)).status).toBe(200);
  });

  it("goes under no change set since, on a later day or its own, whatever it is told stood before it", async () => {
    const undo = (await thing.takeOff()) as Body;
    for (const since of ["2026-11-20", TIMES.applies_from]) {
      expect((await send("/api/slot-times", { ...TIMES, applies_from: since, day_end: "21:45" })).status).toBe(201);
      expect(codeOf(await thing.putBack({ ...undo, before: since }))).toBe("not_changeable");
      await send("/api/slot-times/withdraw", { applies_from: since });
    }
  });

  it("stays off with a visit booked on its day or later, once its day has come, and with other hours", async () => {
    const undo = (await thing.takeOff()) as Body;
    expect(codeOf(await thing.putBack({ ...undo, day_end: "21:45" }))).toBe("not_changeable");
    const visitOn = (day: string) =>
      env.DB.prepare(
        "UPDATE appointments SET window_start = ?1 || 'T04:30:00.000Z', window_end = ?1 || 'T06:00:00.000Z'",
      )
        .bind(day)
        .run();
    await visitOn("2026-11-08");
    expect(codeOf(await thing.putBack(undo))).toBe("not_changeable");
    await visitOn("2026-09-22");
    minutes(46 * 24 * 60);
    expect(codeOf(await thing.putBack(undo))).toBe("not_changeable");
    expect(await thing.stands()).toBeNull();
  });
});

describe("a supplier's item", () => {
  it("stays off where the pack or the currency its price was for has changed", async () => {
    const undo = await THINGS["a supplier's item taken off"]?.takeOff();
    await env.DB.prepare("UPDATE consumables SET sku_size = 24 WHERE code = 'solvent'").run();
    expect((await send(`/api/suppliers/${supplier}/items`, undo)).status).toBe(409);
    await env.DB.prepare("UPDATE consumables SET sku_size = 1 WHERE code = 'solvent'").run();
    await env.DB.prepare("UPDATE suppliers SET currency = 'INR'").run();
    expect((await send(`/api/suppliers/${supplier}/items`, undo)).status).toBe(409);
    await env.DB.prepare("DELETE FROM suppliers").run();
    expect((await send(`/api/suppliers/${supplier}/items`, undo)).status).toBe(404);
  });
});
