// Technicians' tools (src/domain/inventory/tools.ts, tool-changes.ts; docs/decisions/0374-tools-and-kits.md). NOW is
// Monday 21 September 2026, 12 noon in India. Every name is made up.
//
// What these hold: each piece of a tool has its own label, cost and history; it is spare, in use, in repair, on its way,
// missing, lost or retired as it is moved, checked and settled; its technician says once a quarter that they have it;
// and no job, count or expected use counts it.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase } from "../helpers.ts";
import { IMRAN, JOB, SAMEER, working, type Working } from "../job-fixtures.ts";

let job: Working;

interface Tool {
  id: string;
  label: string;
  status: string;
  place: { id: string } | null;
  cost: number;
  bought_on: string;
}

interface Tools {
  tools: Tool[];
  items: { code: string; name: string; cost: number }[];
}

interface Kit {
  held: { code: string }[];
  tools: { label: string; status: string }[];
  check_by: string | null;
}

const toolsOf = async (response: Response) => (await response.json<Tools>()).tools;
const tools = async () => toolsOf(await job.opsGet("/api/tools"));
const kit = async () => (await job.get("/api/tech/kit")).json<Kit>();
const first = async (): Promise<Tool> => {
  const [tool] = await tools();
  if (tool === undefined) throw new Error("no tool");
  return tool;
};
const change = async (what: string, body?: object) =>
  job.opsPost(`/api/tools/${(await first()).id}${what}`, body, what === "" ? "PATCH" : undefined);
const move = (to: string) => change("/move", { to, delivery_id: crypto.randomUUID() });
const events = async () =>
  (
    await (
      await job.opsGet(`/api/tools/${(await first()).id}`)
    ).json<{ history: { what: string; note: string | null }[] }>()
  ).history;
const history = async () => (await events()).map((event) => event.what);
const REPAIR = { in_repair: true, note: "Blade slipping" };

/** The first tool in Imran's kit, sent there and received. */
async function inImransKit(): Promise<void> {
  expect((await move(IMRAN)).status).toBe(200);
  const { deliveries } = await (await job.get("/api/tech/kit")).json<{ deliveries: { id: string }[] }>();
  const path = `/api/tech/kit/deliveries/${deliveries[0]?.id ?? ""}/receive`;
  expect((await job.post(path, { not_received: [] }, crypto.randomUUID())).status).toBe(200);
}

beforeEach(async () => {
  await markDatabase();
  job = await working("service");
  await job.opsPost("/api/consumables", { name: "Clipper", tool: true, sku_cost: 650_000 });
  const bought = { consumable_code: "clipper", quantity: 2, cost: 700_000, bought_on: "2026-09-01" };
  expect((await job.opsPost("/api/tools", bought)).status).toBe(201);
});

describe("a tool added", () => {
  it("is labelled piece by piece, spare at the warehouse, with its own cost and day", async () => {
    const [one, two] = await tools();
    expect(one).toMatchObject({
      status: "spare",
      place: { id: "central" },
      cost: 700_000,
      bought_on: "2026-09-01",
    });
    expect(one?.label).toMatch(/^T-0001/);
    expect(two?.label).toMatch(/^T-0002/);
    const { items } = await (await job.opsGet("/api/tools")).json<Tools>();
    expect(items).toEqual([{ code: "clipper", name: "Clipper", cost: 650_000 }]);
  });

  it("is refused for what is no tool, and for a day to come", async () => {
    await job.opsPost("/api/consumables", { name: "Glue", unit: "ml", sku_cost: 100 });
    const tool = { quantity: 1, cost: 1, bought_on: "2026-09-01" };
    const glue = await job.opsPost("/api/tools", { ...tool, consumable_code: "glue" });
    expect(await glue.json()).toMatchObject({ error: { fields: ["consumable_code"] } });
    const ahead = await job.opsPost("/api/tools", { ...tool, consumable_code: "clipper", bought_on: "2026-09-22" });
    expect(await ahead.json()).toMatchObject({ error: { fields: ["bought_on"] } });
  });

  it("is in no count, and not among what a kit uses up", async () => {
    await inImransKit();
    expect((await kit()).held).toEqual([]);
    expect((await kit()).tools).toMatchObject([{ status: "in_use" }]);
    const counted = await job.opsPost("/api/count-tasks", { place_id: IMRAN });
    expect(await counted.text()).not.toContain("clipper");
  });

  it("is used up by no job", async () => {
    await inImransKit();
    await job.workTo("consumables");
    const used = { items: [{ code: "clipper", quantity: 1 }], short_reason: "other" };
    const refused = await job.post(`/api/tech/jobs/${JOB}/consumables`, used, "event-consumables-tool");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["items"] } });
    expect((await first()).status).toBe("in_use");
  });
});

describe("a tool's cost and repair", () => {
  it("changes the one piece's cost", async () => {
    const changed = await toolsOf(await change("", { cost: 650_000 }));
    expect(changed.map((tool) => tool.cost)).toEqual([650_000, 700_000]);
  });

  it("keeps one in repair from being sent, until it is back", async () => {
    expect((await toolsOf(await change("", REPAIR)))[0]?.status).toBe("in_repair");
    expect(await (await move(IMRAN)).json()).toMatchObject({ error: { fields: ["to"] } });
    expect((await toolsOf(await change("", { in_repair: false })))[0]?.status).toBe("spare");
    expect(await history()).toEqual(["held", "in_repair", "repaired"]);
    await inImransKit();
    expect((await first()).status).toBe("in_use");
  });

  it("goes for repair with why, which its history keeps", async () => {
    const unsaid = await change("", { in_repair: true });
    expect(unsaid.status).toBe(400);
    expect(await unsaid.json()).toMatchObject({ error: { fields: ["note"] } });
    await change("", REPAIR);
    await change("", { in_repair: false });
    expect((await events()).map(({ what, note }) => ({ what, note }))).toEqual([
      { what: "held", note: null },
      { what: "in_repair", note: "Blade slipping" },
      { what: "repaired", note: null },
    ]);
  });
});

describe("a tool moved", () => {
  it("is on its way to a technician until they receive it, and back at the warehouse at once", async () => {
    expect((await toolsOf(await move(IMRAN)))[0]).toMatchObject({ status: "on_its_way", place: { id: IMRAN } });
    expect((await move("central")).status).toBe(409);
    const { deliveries } = await (
      await job.get("/api/tech/kit")
    ).json<{ deliveries: { id: string; kind: string }[] }>();
    expect(deliveries).toMatchObject([{ kind: "items" }]);
    await job.post(`/api/tech/kit/deliveries/${deliveries[0]?.id ?? ""}/receive`, { not_received: [] }, "event-1");
    expect(await first()).toMatchObject({ status: "in_use", place: { id: IMRAN } });
    expect((await toolsOf(await move("central")))[0]).toMatchObject({ status: "spare", place: { id: "central" } });
    expect((await move("central")).status).toBe(400);
  });
});

describe("a tool lost, found or retired", () => {
  it("is out of the stock with why, and back at the warehouse once found", async () => {
    await inImransKit();
    expect((await toolsOf(await change("/lost", { note: "Left in an auto" })))[0]?.status).toBe("lost");
    expect((await kit()).tools).toEqual([]);
    expect((await change("/lost", { note: "Again" })).status).toBe(409);
    expect((await toolsOf(await change("/found")))[0]).toMatchObject({ status: "spare", place: { id: "central" } });
    expect((await toolsOf(await change("/retire", { note: "Motor gone" })))[0]?.status).toBe("retired");
    expect((await change("/found")).status).toBe(409);
  });

  it("leaves its lot when lost, and is back in it once found", async () => {
    await env.DB.prepare("UPDATE consumables SET shelf_life_days = 900 WHERE code = 'clipper'").run();
    const bought = { consumable_code: "clipper", quantity: 1, cost: 700_000, bought_on: "2026-09-01" };
    const added = (await toolsOf(await job.opsPost("/api/tools", bought))).at(-1);
    const inLot = () => env.DB.prepare("SELECT SUM(quantity) AS held FROM stock_lot_moves").first<number>("held");
    await job.opsPost(`/api/tools/${added?.id ?? ""}/lost`, { note: "Left in an auto" });
    expect(await inLot()).toBe(0);
    await job.opsPost(`/api/tools/${added?.id ?? ""}/found`);
    expect(await inLot()).toBe(1);
  });

  it("is not found twice", async () => {
    await change("/lost", { note: "Gone" });
    const [one, two] = await Promise.all([change("/found"), change("/found")]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const balance = await env.DB.prepare(
      "SELECT quantity FROM stock_balances WHERE consumable_code = 'clipper' AND place = 'central'",
    ).first<number>("quantity");
    expect(balance).toBe(2);
  });
});

describe("a technician's check of their tools", () => {
  const check = (body: object) => job.post("/api/tech/kit/tools/check", body, crypto.randomUUID());

  it("is due by the quarter's end for tools held since before it", async () => {
    await inImransKit();
    expect((await kit()).check_by).toBeNull();
    await env.DB.prepare("UPDATE stock_units SET moved_at = '2026-06-30T10:00:00.000Z' WHERE state = 'held'").run();
    expect((await kit()).check_by).toBe("2026-09-30");
    const { label } = await first();
    expect(await (await check({ have: [label], missing: [] })).json()).toMatchObject({ check_by: null });
    expect((await history()).at(-1)).toBe("checked");
  });

  it("marks one they cannot find missing, a task for ops until it is found or lost", async () => {
    await inImransKit();
    const { label } = await first();
    expect(await (await check({ have: [], missing: [label] })).json()).toMatchObject({
      tools: [{ label, status: "missing" }],
    });
    expect((await first()).status).toBe("missing");
    const board = await (
      await job.opsGet("/api/tasks")
    ).json<{ groups: { group: string; tasks: { id: string; facts: object }[] }[] }>();
    expect(board.groups.find((each) => each.group === "items_missing")?.tasks).toMatchObject([
      { id: IMRAN, facts: { items: [{ name: "Clipper", label, quantity: 1 }] } },
    ]);
    expect((await toolsOf(await change("/found")))[0]).toMatchObject({ status: "in_use", place: { id: IMRAN } });

    // Ops found it and moved it on: it is missing nowhere.
    await check({ have: [], missing: [label] });
    expect((await toolsOf(await move("central")))[0]).toMatchObject({ status: "spare", place: { id: "central" } });
  });

  it("passes over a tool not in their own kit", async () => {
    const { label } = await first();
    await check({ have: [], missing: [label] });
    expect((await first()).status).toBe("spare");
  });
});

describe("a technician with a tool", () => {
  it("is not deleted, as their kit holds it", async () => {
    await env.DB.prepare("UPDATE appointments SET technician_id = NULL").run();
    expect((await move(SAMEER)).status).toBe(200);
    expect((await job.opsPost(`/api/technicians/${SAMEER}/delete`)).status).toBe(409);
  });
});
