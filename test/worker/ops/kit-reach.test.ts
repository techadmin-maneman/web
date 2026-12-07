// A grant of one city, over technicians' tools and what they are sent (src/routes/ops/tools.ts, technician-kit.ts;
// docs/decisions/0376-tools-and-kits.md). Imran is Gurgaon's and Sameer Delhi's. NOW is Monday 21 September 2026, 12 noon
// in India. Every name is made up.
//
// What these hold: staff of one city change no tool of another's, send nothing to a technician of another's or from
// where they do not reach, decline and settle nothing of another's; they read no cost, no supplier, nothing of what the
// warehouse holds and no part of a tool's history that happened elsewhere.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { captureLogs, markDatabase, request } from "../helpers.ts";
import { IMRAN, SAMEER, working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "./staff-fixtures.ts";

interface Tool {
  id: string;
  label: string;
  status: string;
  place: { id: string } | null;
  cost: number | null;
}

interface Record {
  tool: Tool;
  purchase: object | null;
  history: { what: string; place: { id: string } | null }[];
}

let job: Working;
/** Gurgaon's stockroom. */
let room: string;

const GLUE = { consumable_code: "glue", quantity: 1 };

/** Supply chain's Manage in one city. */
async function staffIn(city: string): Promise<App> {
  const email = `${city.toLowerCase()}-stock@maneman.in`;
  await enforce();
  await listStaff(email, [`supply_chain:manage:city:${city}`, `dispatch:view:city:${city}`]);
  return opsAs(person(email));
}

const ops = async () => (await (await job.opsGet("/api/tools")).json<{ tools: Tool[] }>()).tools;
/** The tool last added. */
const last = async (): Promise<Tool> => {
  const tool = (await ops()).at(-1);
  if (tool === undefined) throw new Error("no tool");
  return tool;
};

/** A tool of Imran's, sent from the warehouse and received. */
async function imransTool(): Promise<string> {
  const { id } = await last();
  await job.opsPost(`/api/tools/${id}/move`, { to: IMRAN, delivery_id: crypto.randomUUID() });
  await receive();
  return id;
}

async function receive(short = 0): Promise<void> {
  const { deliveries } = await (
    await job.get("/api/tech/kit")
  ).json<{ deliveries: { id: string; lines: { transfer_id: string }[] }[] }>();
  const [delivery] = deliveries;
  const missing = delivery?.lines.slice(0, short).map((line) => ({ transfer_id: line.transfer_id, quantity: 1 })) ?? [];
  const path = `/api/tech/kit/deliveries/${delivery?.id ?? ""}/receive`;
  expect((await job.post(path, { not_received: missing }, crypto.randomUUID())).status).toBe(200);
}

const items = (from: string) => ({
  id: crypto.randomUUID(),
  kind: "items",
  template_id: null,
  request_id: null,
  from,
  lines: [GLUE],
});

/** Where the stock finds a tool by its label. */
const unitPath = async (id: string): Promise<string> => {
  const { tool } = await read<Record>(job.ops, `/api/tools/${id}`);
  return `/api/stock/units/${tool.label}`;
};

/** Where a piece has been, as the stock's answer to its label says. */
const placesOf = async (app: App, path: string) =>
  (await read<{ history: { place_id: string | null }[] }>(app, path)).history.map((line) => line.place_id);

const patch = (app: App, path: string, body: object) =>
  request(app, path, {
    method: "PATCH",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const read = async <Body>(app: App, path: string): Promise<Body> => {
  const response = await request(app, path);
  expect(response.status).toBe(200);
  return response.json<Body>();
};

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  job = await working();
  await env.DB.batch([
    env.DB.prepare("UPDATE technicians SET city = 'Gurgaon' WHERE id = ?1").bind(IMRAN),
    env.DB.prepare("UPDATE technicians SET city = 'Delhi' WHERE id = ?1").bind(SAMEER),
  ]);
  await job.opsPost("/api/consumables", { name: "Glue", unit: "ml", sku: "bottle", sku_size: 150, sku_cost: 90_000 });
  await job.opsPost("/api/consumables", { name: "Clipper", tool: true, sku_cost: 650_000 });
  await job.opsPost("/api/stock/deliveries", { consumable_code: "glue", quantity: 600 });
  const bought = { consumable_code: "clipper", quantity: 1, cost: 700_000, bought_on: "2026-09-01" };
  expect((await job.opsPost("/api/tools", bought)).status).toBe(201);
  const added = await job.opsPost("/api/stock/places", {
    kind: "stockroom",
    name: "Gurgaon stockroom",
    parent_id: "central",
    city: "Gurgaon",
  });
  const { places } = await added.json<{ places: { id: string; name: string }[] }>();
  room = places.find((place) => place.name === "Gurgaon stockroom")?.id ?? "";
  await job.opsPost("/api/stock/counts", { consumable_code: "glue", place_id: room, counted: 300 });
});

describe("a tool of another city", () => {
  it("is neither read, changed, moved, lost nor retired", async () => {
    const id = await imransTool();
    const delhi = await staffIn("Delhi");
    expect((await read<{ tools: Tool[] }>(delhi, "/api/tools")).tools).toEqual([]);
    expect((await request(delhi, `/api/tools/${id}`)).status).toBe(404);
    expect((await patch(delhi, `/api/tools/${id}`, { in_repair: true, note: "Blade slipping" })).status).toBe(404);
    for (const [what, body] of [
      ["move", { to: SAMEER, delivery_id: crypto.randomUUID() }],
      ["lost", { note: "Gone" }],
      ["retire", { note: "Old" }],
      ["found", {}],
    ] as const) {
      expect((await post(delhi, `/api/tools/${id}/${what}`, body)).status, what).toBe(404);
    }
    const [still] = (await read<{ tools: Tool[] }>(await staffIn("Gurgaon"), "/api/tools")).tools;
    expect(still).toMatchObject({ id, status: "in_use", place: { id: IMRAN } });
  });

  it("is moved only to where its own city's staff reach", async () => {
    const id = await imransTool();
    const gurgaon = await staffIn("Gurgaon");
    for (const to of [SAMEER, "central"]) {
      const moved = await post(gurgaon, `/api/tools/${id}/move`, { to, delivery_id: crypto.randomUUID() });
      expect(moved.status, to).toBe(404);
    }
    const here = await post(gurgaon, `/api/tools/${id}/move`, { to: room, delivery_id: crypto.randomUUID() });
    expect(here.status).toBe(200);
  });

  // Lost, it is found at the warehouse, which is in no city.
  it("is lost by its own city, and found by those who reach the warehouse", async () => {
    const id = await imransTool();
    const gurgaon = await staffIn("Gurgaon");
    expect((await post(gurgaon, `/api/tools/${id}/lost`, { note: "Left in an auto" })).status).toBe(200);
    expect((await post(gurgaon, `/api/tools/${id}/found`, {})).status).toBe(404);
  });
});

describe("what is sent", () => {
  it("goes to a technician of theirs, from a place of theirs", async () => {
    const delhi = await staffIn("Delhi");
    const gurgaon = await staffIn("Gurgaon");
    const send = (app: App, technician: string, from: string) =>
      post(app, `/api/technicians/${technician}/kit/deliveries`, items(from));

    expect((await send(gurgaon, SAMEER, room)).status).toBe(404);
    for (const [app, technician, from] of [
      [delhi, SAMEER, room],
      [gurgaon, IMRAN, "central"],
    ] as const) {
      const refused = await send(app, technician, from);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { fields: ["from"] } });
    }
    expect((await send(gurgaon, IMRAN, room)).status).toBe(200);
  });

  it("is declined only by the technician's own city", async () => {
    const id = crypto.randomUUID();
    const asking = { id, replaces: null, reason: "running_low", items: [{ code: "glue", quantity: 1 }] };
    expect((await job.post("/api/tech/kit/requests", asking, crypto.randomUUID())).status).toBe(200);
    const gurgaon = await staffIn("Gurgaon");
    const decline = (app: App, technician = IMRAN) =>
      post(app, `/api/technicians/${technician}/kit/requests/${id}/decline`, { reason: "Enough left" });
    expect((await decline(await staffIn("Delhi"))).status).toBe(404);
    expect((await decline(gurgaon, SAMEER)).status).toBe(404);
    expect((await decline(gurgaon)).status).toBe(200);
  });

  it("is settled, not received, by the technician's own city: back only where they reach it", async () => {
    await job.opsPost(`/api/technicians/${IMRAN}/kit/deliveries`, items("central"));
    await receive(1);
    const { not_received: missing } = await (
      await job.opsGet(`/api/technicians/${IMRAN}/kit`)
    ).json<{ not_received: { transfer_id: string }[] }>();
    const path = `/api/technicians/${IMRAN}/kit/not-received/${missing[0]?.transfer_id ?? ""}`;
    const gurgaon = await staffIn("Gurgaon");
    expect((await post(await staffIn("Delhi"), path, { outcome: "lost" })).status).toBe(404);
    expect((await post(gurgaon, path.replace(IMRAN, SAMEER), { outcome: "lost" })).status).toBe(404);
    expect((await post(gurgaon, path, { outcome: "back" })).status).toBe(404);
    expect(
      await read<{ not_received: object[] }>(gurgaon, `/api/technicians/${IMRAN}/kit`),
      "back where they do not reach is not offered",
    ).toMatchObject({ not_received: [{ back_to: null }] });
    expect((await post(gurgaon, path, { outcome: "lost" })).status).toBe(200);
  });
});

describe("what one city's staff read", () => {
  it("is no cost, nor what the warehouse holds", async () => {
    await imransTool();
    const asking = {
      id: crypto.randomUUID(),
      replaces: null,
      reason: "running_low",
      items: [{ code: "glue", quantity: 1 }],
    };
    await job.post("/api/tech/kit/requests", asking, crypto.randomUUID());
    const gurgaon = await staffIn("Gurgaon");

    const tools = await read<{ tools: Tool[]; items: { cost: number | null }[] }>(gurgaon, "/api/tools");
    expect(tools.tools).toMatchObject([{ cost: null }]);
    expect(tools.items).toMatchObject([{ cost: null }]);
    const kits = await read<{ items: { sku_cost: number | null }[]; held: { place_id: string }[] }>(
      gurgaon,
      "/api/kit-templates",
    );
    expect(new Set(kits.items.map((item) => item.sku_cost))).toEqual(new Set([null]));
    expect(new Set(kits.held.map((held) => held.place_id))).toEqual(new Set([room]));
    const kit = await read<{ tools: Tool[] }>(gurgaon, `/api/technicians/${IMRAN}/kit`);
    expect(kit.tools).toMatchObject([{ cost: null }]);
    const board = await read<{ groups: { group: string; tasks: { facts: object }[] }[] }>(gurgaon, "/api/tasks");
    expect(board.groups.find((each) => each.group === "kit_request")?.tasks).toMatchObject([
      { facts: { items: [{ code: "glue", in_warehouse: null }] } },
    ]);
  });

  it("is a tool's history from when it came to their city", async () => {
    const id = await imransTool();
    const record = await read<Record>(await staffIn("Gurgaon"), `/api/tools/${id}`);
    expect(record.purchase).toBeNull();
    expect(record.tool.cost).toBeNull();
    expect(record.history).toMatchObject([
      { what: "in_transit", place: { id: IMRAN } },
      { what: "held", place: { id: IMRAN } },
    ]);
  });

  it("is no more of it by its label, in the stock", async () => {
    const id = await imransTool();
    const path = await unitPath(id);
    expect(await placesOf(job.ops, path)).toEqual(["central", IMRAN, IMRAN]);
    expect(await placesOf(await staffIn("Gurgaon"), path)).toEqual([IMRAN, IMRAN]);
    expect((await request(await staffIn("Delhi"), path)).status).toBe(404);
  });

  it("is nothing of the city it came from", async () => {
    const id = await imransTool();
    for (const to of ["central", SAMEER]) {
      const moved = await job.opsPost(`/api/tools/${id}/move`, { to, delivery_id: crypto.randomUUID() });
      expect(moved.status, to).toBe(200);
    }
    const path = await unitPath(id);
    const delhi = await staffIn("Delhi");
    expect(await placesOf(delhi, path)).toEqual([SAMEER]);
    expect((await read<Record>(delhi, `/api/tools/${id}`)).history).toMatchObject([{ place: { id: SAMEER } }]);
  });

  it("is put right by those who read it: a cost is not theirs to change", async () => {
    const id = await imransTool();
    const gurgaon = await staffIn("Gurgaon");
    const refused = await patch(gurgaon, `/api/tools/${id}`, { cost: 1 });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "not_permitted" } });
    expect((await patch(gurgaon, `/api/tools/${id}`, { in_repair: true, note: "Blade slipping" })).status).toBe(200);
  });
});
