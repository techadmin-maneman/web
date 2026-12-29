// What is taken off in the console, and put back by its Undo (src/domain/platform/put-back.ts,
// docs/decisions/0478-what-is-taken-off-is-put-back.md). Each removal answers what it took, whatever the page had read, and
// its Undo sends that back untouched: it goes back just so, once, and never over what a colleague has done since. NOW is
// Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, NOW } from "../helpers.ts";
import { working, type Working } from "../job-fixtures.ts";

let job: Working;
let now: Date;
let supplier: string;
let partner: string;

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
  /** The actions its two entries bear. */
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

const THINGS: Record<string, Thing> = {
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

const entriesOf = async ({ entries }: Thing): Promise<number[]> =>
  Promise.all(
    entries.map(async (action) => {
      const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?1")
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
    expect([late.status, codeOf(late)]).toEqual([409, "not_changeable"]);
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
