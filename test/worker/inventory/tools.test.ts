// Technicians' tools (src/domain/inventory/tools.ts, tool-changes.ts; docs/decisions/0378-tools-and-kits.md). NOW is
// Monday 21 September 2026, 12 noon in India. Every name is made up.
//
// What these hold: each piece of a tool has its own label, cost and history; it is spare, in use, in repair, on its way,
// missing, lost or retired as it is moved, checked and settled; its technician says once a quarter that they have it;
// and no job, count or expected use takes it in.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { raiseCountTasks } from "../../../src/domain/inventory/cycle-counts.ts";
import { classDaysOf, CYCLE_COUNTS } from "../../../src/policy/cycle-counts.ts";
import { markDatabase, NOW } from "../basics.ts";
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

describe("a tool among the items", () => {
  const act = (what: string, code = "clipper", body?: object) => job.opsPost(`/api/consumables/${code}/${what}`, body);

  it("is deleted only where it has no piece, and says so otherwise", async () => {
    await job.opsPost("/api/consumables", { name: "Trimmer", tool: true, sku_cost: 250_000 });
    expect((await act("delete", "trimmer")).status).toBe(200);
    const refused = await act("delete");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "has_pieces" } });
  });

  it("is retired from a day and restored", async () => {
    const from = async () =>
      (
        await (
          await job.opsGet("/api/consumables")
        ).json<{ consumables: { code: string; retired_from: string | null }[] }>()
      ).consumables.find((each) => each.code === "clipper")?.retired_from;
    expect((await act("retire", "clipper", { from: "2026-09-21" })).status).toBe(200);
    expect(await from()).toBe("2026-09-21");
    expect((await act("restore")).status).toBe(200);
    expect(await from()).toBeNull();
  });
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

  it("is not among what a kit uses up", async () => {
    await inImransKit();
    expect((await kit()).held).toEqual([]);
    expect((await kit()).tools).toMatchObject([{ status: "in_use" }]);
  });
});

describe("a tool beside what is used up", () => {
  beforeEach(async () => {
    await inImransKit();
    await job.opsPost("/api/consumables", { name: "Glue", unit: "ml", sku_cost: 100 });
  });

  it("is in no count: none is raised for it, started of it, or set for it", async () => {
    const raised = () => raiseCountTasks(env.DB, "2026-09-21", NOW, classDaysOf(CYCLE_COUNTS));
    const start = (code: string) => job.opsPost("/api/count-tasks", { place_id: IMRAN, consumable_code: code });
    const listed = async () =>
      (await job.opsGet("/api/count-tasks")).json<{
        tasks: { id: string; place_id: string }[];
        classes: { consumable_code: string }[];
      }>();
    // The warehouse and Imran's kit hold a tool each, and nothing else.
    expect(await raised()).toBe(0);
    const refused = await start("clipper");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["consumable_code"] } });

    await job.opsPost("/api/stock/counts", { consumable_code: "glue", place_id: IMRAN, counted: 100 });
    expect(await raised()).toBe(1);
    const { tasks, classes } = await listed();
    const task = await job.opsGet(`/api/count-tasks/${tasks[0]?.id ?? ""}`);
    expect(await task.json()).toMatchObject({ items: [{ consumable_code: "glue" }] });
    expect(classes.map((item) => item.consumable_code)).toEqual(["glue"]);
    expect((await start("glue")).status).toBe(201);
  });

  it("is what no service is expected to use, and no job is offered", async () => {
    const expected = (code: string) =>
      job.opsPost("/api/service-usage", { visit_type: "service", tier: "standard", items: [{ code, quantity: 1 }] });
    const refused = await expected("clipper");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["items.0.code"] } });
    expect((await expected("glue")).status).toBe(200);

    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ consumables: { code: string }[] }>();
    expect(card.consumables.map((item) => item.code)).toEqual(["glue"]);
  });

  it("is used up by no job", async () => {
    await job.workTo("consumables");
    const used = { items: [{ code: "clipper", quantity: 1 }], short_reason: "other" };
    const refused = await job.post(`/api/tech/jobs/${JOB}/consumables`, used, "event-consumables-tool");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["items", "items.clipper"] } });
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

describe("a tool sent to a technician", () => {
  it("is sent once, the same move tried again", async () => {
    const move = { to: IMRAN, delivery_id: crypto.randomUUID() };
    expect((await change("/move", move)).status).toBe(200);
    expect((await change("/move", move)).status).toBe(409);
    expect(await history()).toEqual(["held", "in_transit"]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS sent FROM stock_transfers").first<number>("sent")).toBe(1);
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

const check = (body: object) => job.post("/api/tech/kit/tools/check", body, crypto.randomUUID());

describe("a tool found by its label", () => {
  it("stands as its own record says", async () => {
    const { label } = await first();
    const status = async () =>
      (await (await job.opsGet(`/api/stock/units/${label}`)).json<{ tool_status: string }>()).tool_status;
    expect(await status()).toBe("spare");
    await inImransKit();
    await check({ have: [], missing: [label] });
    expect(await status()).toBe("missing");
    await change("/lost", { note: "Left in an auto" });
    expect(await status()).toBe("lost");
  });

  it("comes with everything that happened to it", async () => {
    const { label } = await first();
    await change("", REPAIR);
    await change("", { in_repair: false });
    await inImransKit();
    await check({ have: [label], missing: [] });
    await check({ have: [], missing: [label] });
    const found = await job.opsGet(`/api/stock/units/${label}`);
    const { history } = await found.json<{ history: { state: string; place_id: string }[] }>();
    expect(history.map(({ state, place_id }) => [state, place_id])).toEqual([
      ["held", "central"],
      ["in_repair", "central"],
      ["repaired", "central"],
      ["in_transit", IMRAN],
      ["held", IMRAN],
      ["checked", IMRAN],
      ["not_found", IMRAN],
    ]);
  });
});

describe("a technician's check of their tools", () => {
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
