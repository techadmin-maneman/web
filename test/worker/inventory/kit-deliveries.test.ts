// What a technician is sent (src/domain/inventory/kit-deliveries.ts, kit-templates.ts, not-received.ts, kit-requests.ts;
// docs/decisions/0378-tools-and-kits.md). NOW is Monday 21 September 2026, 12 noon in India. Every name is made up.
//
// What these hold: a kit is issued once, from a template, of what the warehouse holds; it reaches the kit when its
// technician receives it, but for what they mark not received, which ops find or lose; and a technician asks for items,
// saying what is left after a spill, until ops send them or decline.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, request } from "../helpers.ts";
import { IMRAN, SAMEER, working, type Working } from "../job-fixtures.ts";

let job: Working;

interface Templates {
  templates: { id: string; name: string; lines: object[]; technicians: { id: string }[] }[];
  held: { place_id: string; consumable_code: string; quantity: number }[];
  joiners: { id: string; name: string }[];
}

interface Items {
  has_kit: boolean;
  request: { id: string; reason: string | null; note: string | null; items: object[] } | null;
  not_received: { transfer_id: string; code: string; label: string | null; quantity: number; sent_again: boolean }[];
  coming: { code: string; quantity: number }[];
  tools: { id: string; label: string; status: string; cost: number }[];
}

interface Kit {
  held: { code: string; quantity: number; sku: string; sku_size: number }[];
  coming: object[];
  asked: { id: string; items: object[] } | null;
  deliveries: {
    id: string;
    kind: string;
    lines: { transfer_id: string; name: string; label: string | null; quantity: number; sku: string }[];
  }[];
  tools: { label: string; name: string; status: string }[];
  check_by: string | null;
}

interface Task {
  id: string;
  facts: Record<string, unknown>;
}

const kit = async () => (await job.get("/api/tech/kit")).json<Kit>();
const sentTo = async (id = IMRAN) => (await job.opsGet(`/api/technicians/${id}/kit`)).json<Items>();
const templates = async () => (await job.opsGet("/api/kit-templates")).json<Templates>();
const tasksOf = async (group: string): Promise<Task[]> => {
  const board = await (await job.opsGet("/api/tasks")).json<{ groups: { group: string; tasks: Task[] }[] }>();
  return board.groups.find((each) => each.group === group)?.tasks ?? [];
};
const alerts = async () =>
  (await (await job.get("/api/tech/alerts")).json<{ alerts: { kind: string; note: string | null }[] }>()).alerts.map(
    ({ kind, note }) => ({ kind, note }),
  );
const atTheWarehouse = async (code: string) =>
  env.DB.prepare("SELECT quantity FROM stock_balances WHERE consumable_code = ?1 AND place = 'central'")
    .bind(code)
    .first<number>("quantity");

/** Two bottles of 150 ml and a clipper, as Imran's kit. */
const LINES = [
  { consumable_code: "glue", quantity: 2 },
  { consumable_code: "clipper", quantity: 1 },
];
const LINES_ASKED = [
  { code: "glue", quantity: 2 },
  { code: "clipper", quantity: 1 },
];
const send = (over: object = {}, technician = IMRAN) =>
  job.opsPost(`/api/technicians/${technician}/kit/deliveries`, {
    id: crypto.randomUUID(),
    kind: "kit",
    template_id: null,
    request_id: null,
    from: "central",
    lines: LINES,
    ...over,
  });
const receive = async (missing: { transfer_id: string; quantity: number }[] = []) => {
  const [delivery] = (await kit()).deliveries;
  return job.post(
    `/api/tech/kit/deliveries/${delivery?.id ?? ""}/receive`,
    { not_received: missing },
    crypto.randomUUID(),
  );
};
const ask = (body: object) =>
  job.post("/api/tech/kit/requests", { id: crypto.randomUUID(), replaces: null, ...body }, crypto.randomUUID());

beforeEach(async () => {
  await markDatabase();
  job = await working("service");
  await job.opsPost("/api/consumables", { name: "Glue", unit: "ml", sku: "bottle", sku_size: 150, sku_cost: 90_000 });
  await job.opsPost("/api/consumables", { name: "Clipper", tool: true, sku_cost: 650_000 });
  await job.opsPost("/api/stock/deliveries", { consumable_code: "glue", quantity: 600 });
  const tools = { consumable_code: "clipper", quantity: 2, cost: 700_000, bought_on: "2026-09-01" };
  expect((await job.opsPost("/api/tools", tools)).status).toBe(201);
});

describe("a kit template", () => {
  it("is added, changed and deleted, and no two have one name", async () => {
    const added = await job.opsPost("/api/kit-templates", { name: "Standard", lines: LINES });
    expect(added.status).toBe(201);
    const [template] = (await added.json<Templates>()).templates;
    expect(template).toMatchObject({ name: "Standard", lines: expect.arrayContaining(LINES) as object[] });
    const path = `/api/kit-templates/${template?.id ?? ""}`;

    const twice = await job.opsPost("/api/kit-templates", { name: "standard", lines: LINES });
    expect(await twice.json()).toMatchObject({ error: { code: "invalid_request", fields: ["name"] } });

    const changed = await job.opsPost(path, { name: "Standard", lines: LINES.slice(1) }, "PATCH");
    expect((await changed.json<Templates>()).templates).toMatchObject([{ name: "Standard", lines: LINES.slice(1) }]);

    expect((await job.opsPost(path, undefined, "DELETE")).status).toBe(204);
    expect((await templates()).templates).toEqual([]);
    expect((await job.opsPost(path, undefined, "DELETE")).status).toBe(404);
  });

  it("takes no hair system, nor an item unknown or named twice", async () => {
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', '2026-09-21T06:30:00.000Z')`,
    ).run();
    const hair = await job.opsPost("/api/hair-systems", {
      product: "essential",
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 20,
      density_percent: 100,
      unit_cost: 1_200_000,
    });
    const { code } = await hair.json<{ code: string }>();
    const twice = await job.opsPost("/api/kit-templates", { name: "Odd", lines: [LINES[0], LINES[0]] });
    expect(twice.status).toBe(400);
    for (const wrong of [code, "nothing"]) {
      const lines = [{ consumable_code: wrong, quantity: 1 }];
      const refused = await job.opsPost("/api/kit-templates", { name: "Odd", lines });
      expect(await refused.json(), wrong).toMatchObject({ error: { fields: ["lines"] } });
      expect((await send({ lines })).status, wrong).toBe(400);
    }
  });

  it("says what there is to send, in whole SKUs, and who has no kit", async () => {
    const { held, joiners } = await templates();
    expect(held).toContainEqual({ place_id: "central", consumable_code: "glue", quantity: 4 });
    expect(held).toContainEqual({ place_id: "central", consumable_code: "clipper", quantity: 2 });
    expect(joiners.map((each) => each.id)).toEqual([IMRAN, SAMEER]);
  });
});

describe("a kit issued", () => {
  it("leaves the warehouse at once and reaches the kit when its technician receives it, once", async () => {
    expect((await tasksOf("kit_to_issue")).map((task) => task.id).sort()).toEqual([IMRAN, SAMEER].sort());
    expect((await send()).status).toBe(200);
    expect(await atTheWarehouse("glue")).toBe(300);
    expect((await tasksOf("kit_to_issue")).map((task) => task.id)).toEqual([SAMEER]);
    expect(await sentTo()).toMatchObject({
      has_kit: true,
      coming: expect.arrayContaining([
        { code: "glue", quantity: 300 },
        { code: "clipper", quantity: 1 },
      ]) as object[],
      tools: [{ label: expect.stringMatching(/^T-0001/) as string, status: "on_its_way", cost: 700_000 }],
    });
    expect(await alerts()).toEqual([{ kind: "kit_sent", note: null }]);

    const before = await kit();
    expect(before.held).toEqual([]);
    // Received in one go, so it is not among the top-ups, each received by itself.
    expect(before.coming).toEqual([]);
    expect(before.deliveries).toMatchObject([
      {
        kind: "kit",
        lines: [
          { name: "Clipper", quantity: 1, sku: "piece" },
          { name: "Glue", label: null, quantity: 2, sku: "bottle" },
        ],
      },
    ]);

    const received = await receive();
    expect(received.status).toBe(200);
    const after = await received.json<Kit>();
    expect(after.deliveries).toEqual([]);
    expect(after.held).toMatchObject([{ code: "glue", quantity: 300, sku: "bottle", sku_size: 150 }]);
    expect(after.tools).toMatchObject([{ name: "Clipper", status: "in_use" }]);
    // Received this quarter: nothing to check until the next.
    expect(after.check_by).toBeNull();

    expect(
      (
        await job.post(
          `/api/tech/kit/deliveries/${before.deliveries[0]?.id ?? ""}/receive`,
          { not_received: [] },
          "x-again-0001",
        )
      ).status,
    ).toBe(200);
    expect((await kit()).held).toMatchObject([{ code: "glue", quantity: 300 }]);
  });

  it("is issued once to a technician, and one sending tried again sends once", async () => {
    const id = crypto.randomUUID();
    expect((await send({ id })).status).toBe(200);
    expect((await send({ id })).status).toBe(200);
    expect(await atTheWarehouse("glue")).toBe(300);
    const again = await send();
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "not_changeable" } });
    // Items are sent as often as they are asked for.
    expect((await send({ kind: "items", lines: [{ consumable_code: "glue", quantity: 1 }] })).status).toBe(200);
    expect(await atTheWarehouse("glue")).toBe(150);
  });

  it("is not sent again as something else under the same ID", async () => {
    const id = crypto.randomUUID();
    expect((await send({ id })).status).toBe(200);
    for (const other of [LINES.slice(1), [{ consumable_code: "glue", quantity: 3 }, LINES[1]]]) {
      const refused = await send({ id, lines: other });
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ error: { code: "not_changeable" } });
    }
    expect(await atTheWarehouse("glue")).toBe(300);
  });

  it("is issued once however close together two are sent", async () => {
    const sent = await Promise.all([send(), send()]);
    expect(sent.map((each) => each.status).sort()).toEqual([200, 409]);
    expect(await atTheWarehouse("glue")).toBe(300);
    expect(await atTheWarehouse("clipper")).toBe(1);
  });

  it("is sent once, the same sending tried twice at once", async () => {
    const id = crypto.randomUUID();
    const sent = await Promise.all([send({ id }), send({ id })]);
    expect(sent.map((each) => each.status)).toEqual([200, 200]);
    expect(await atTheWarehouse("glue")).toBe(300);
  });

  it("says its ID was used before where it is asked to, received or not, and sends nothing", async () => {
    const [id, one] = [crypto.randomUUID(), [{ consumable_code: "glue", quantity: 1 }]];
    const again = { id, kind: "items", lines: one, unless_sent: true };
    // Never sent: it goes.
    expect((await send(again)).status).toBe(200);
    const isRefused = async (over: object, when: string) => {
      const refused = await send({ ...again, ...over });
      expect(refused.status, when).toBe(409);
      expect(await refused.json(), when).toMatchObject({ error: { code: "already_sent" } });
    };
    await isRefused({}, "on its way");
    await isRefused({ lines: LINES }, "as something else");
    expect((await receive()).status).toBe(200);
    await isRefused({}, "received");
    expect(await atTheWarehouse("glue")).toBe(450);
    // A true second one, under an ID of its own.
    expect((await send({ ...again, id: crypto.randomUUID() })).status).toBe(200);
    expect(await atTheWarehouse("glue")).toBe(300);
  });

  it("plays back a sending's answer under its own key, and under another says it went before", async () => {
    const lines = [{ consumable_code: "glue", quantity: 1 }];
    const sending = { kind: "items", template_id: null, request_id: null, from: "central", lines, unless_sent: true };
    const body = JSON.stringify({ id: crypto.randomUUID(), ...sending });
    const pressed = async (key: string) => {
      const headers = { "Content-Type": "application/json", Origin: "https://maneman.test", "Idempotency-Key": key };
      return (await request(job.ops, `/api/technicians/${IMRAN}/kit/deliveries`, { method: "POST", headers, body }))
        .status;
    };
    expect([await pressed("press-0000001"), await pressed("press-0000001")]).toEqual([200, 200]);
    expect(await pressed("press-0000002")).toBe(409);
    expect(await atTheWarehouse("glue")).toBe(450);
  });

  it("says so too where the two are sent at once", async () => {
    const id = crypto.randomUUID();
    const again = { id, kind: "items", lines: [{ consumable_code: "glue", quantity: 1 }], unless_sent: true };
    const sent = await Promise.all([send(again), send(again)]);
    expect(sent.map((each) => each.status).sort()).toEqual([200, 409]);
    expect(await atTheWarehouse("glue")).toBe(450);
  });

  it("sends the same items twice where two people each send them at once", async () => {
    const items = { kind: "items", lines: [{ consumable_code: "glue", quantity: 1 }] };
    const sent = await Promise.all([send(items), send(items)]);
    expect(sent.map((each) => each.status)).toEqual([200, 200]);
    expect(await atTheWarehouse("glue")).toBe(300);
  });

  it.each([
    ["glue", 4],
    ["clipper", 2],
  ])("sends the last of the %s to one technician, not two", async (code, quantity) => {
    const all = { lines: [{ consumable_code: code, quantity }] };
    const sent = await Promise.all([send(all), send(all, SAMEER)]);
    expect(sent.map((each) => each.status).sort()).toEqual([200, 400]);
    expect(await atTheWarehouse(code)).toBe(0);
    const kits = await Promise.all([sentTo(IMRAN), sentTo(SAMEER)]);
    expect(kits.map((each) => each.has_kit).sort()).toEqual([false, true]);
  });

  it("goes whole or not at all", async () => {
    const short = await send({ lines: [{ consumable_code: "glue", quantity: 5 }, LINES[1]] });
    expect(short.status).toBe(400);
    expect(await short.json()).toMatchObject({ error: { fields: ["lines.glue"] } });
    expect(await atTheWarehouse("glue")).toBe(600);
    expect(await atTheWarehouse("clipper")).toBe(2);
    expect(await sentTo()).toMatchObject({ has_kit: false, coming: [] });
  });

  it("is not sent to a technician switched off", async () => {
    await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(SAMEER).run();
    expect((await send({}, SAMEER)).status).toBe(409);
  });

  it("counts as issued from its template by name, and not once all of it is sent back", async () => {
    const added = await job.opsPost("/api/kit-templates", { name: "Standard", lines: LINES });
    const template = (await added.json<Templates>()).templates[0]?.id ?? "";
    await send({ template_id: template });
    expect((await templates()).templates[0]?.technicians).toMatchObject([{ id: IMRAN }]);

    const { results } = await env.DB.prepare("SELECT id FROM stock_transfers").all<{ id: string }>();
    for (const { id } of results) expect((await job.opsPost(`/api/stock/transfers/${id}/send-back`)).status).toBe(200);
    expect(await sentTo()).toMatchObject({ has_kit: false, tools: [] });
    expect((await templates()).templates[0]?.technicians).toEqual([]);
    expect((await send()).status).toBe(200);
  });

  it("is had by a technician whose kit was stocked before kits were issued", async () => {
    await env.DB.prepare(
      `INSERT INTO kit_deliveries (id, technician_id, kind, from_place, sent_by, sent_at, token)
       VALUES ('before', ?1, 'kit', 'central', 'system', '2026-08-01T00:00:00.000Z', '')`,
    )
      .bind(SAMEER)
      .run();
    expect((await templates()).joiners.map((each) => each.id)).toEqual([IMRAN]);
    expect((await send({}, SAMEER)).status).toBe(409);
  });
});

describe("what did not come", () => {
  /** Imran's kit received but for a bottle and the clipper. */
  const short = async () => {
    await send();
    const lines = (await kit()).deliveries[0]?.lines ?? [];
    const response = await receive(lines.map((line) => ({ transfer_id: line.transfer_id, quantity: 1 })));
    expect(response.status).toBe(200);
  };

  it("is neither in the kit nor the warehouse until ops find it or lose it", async () => {
    await short();
    expect((await kit()).held).toMatchObject([{ code: "glue", quantity: 150 }]);
    expect((await kit()).tools).toEqual([]);
    const { not_received: missing, tools } = await sentTo();
    expect(missing).toMatchObject([
      { code: "clipper", quantity: 1, sent_again: false, back_to: { id: "central", kind: "warehouse" } },
      { code: "glue", label: null, quantity: 150, sent_again: false },
    ]);
    expect(tools).toMatchObject([{ status: "not_received" }]);
    const [task, ...more] = await tasksOf("items_missing");
    expect(more).toEqual([]);
    expect(task).toMatchObject({ id: IMRAN, facts: { technician: "Imran Qureshi", items: [{}, {}] } });

    const settle = (code: string, outcome: string) =>
      job.opsPost(
        `/api/technicians/${IMRAN}/kit/not-received/${missing.find((each) => each.code === code)?.transfer_id ?? ""}`,
        { outcome },
      );
    expect((await settle("glue", "back")).status).toBe(200);
    expect(await atTheWarehouse("glue")).toBe(450);
    const lost = await settle("clipper", "lost");
    expect(lost.status).toBe(200);
    expect(await lost.json()).toMatchObject({ not_received: [], tools: [] });
    const { history } = await (
      await job.opsGet(`/api/tools/${tools[0]?.id ?? ""}`)
    ).json<{ history: { what: string }[] }>();
    expect(history.map((event) => event.what)).toEqual(["held", "in_transit", "missing", "missing"]);
    expect(await atTheWarehouse("clipper")).toBe(1);
    expect(await tasksOf("items_missing")).toEqual([]);
    // Settled once.
    expect((await settle("glue", "back")).status).toBe(404);
    expect(await atTheWarehouse("glue")).toBe(450);
  });

  it("is marked sent again once more of it is on its way", async () => {
    await short();
    // Sent, and received short, before now.
    await env.DB.batch([
      env.DB.prepare("UPDATE kit_deliveries SET sent_at = '2026-09-20T06:00:00.000Z'"),
      env.DB.prepare("UPDATE stock_transfers SET settled_at = '2026-09-20T09:00:00.000Z'"),
    ]);
    await send({ kind: "items", lines: LINES.slice(0, 1) });
    expect((await sentTo()).not_received).toMatchObject([
      { code: "clipper", sent_again: false },
      { code: "glue", sent_again: true },
    ]);
  });

  it("is counted in the item's unit where its SKU's size changed on the way", async () => {
    await send({ lines: [{ consumable_code: "glue", quantity: 4 }] });
    await env.DB.prepare("UPDATE consumables SET sku_size = 7 WHERE code = 'glue'").run();
    const [line] = (await kit()).deliveries[0]?.lines ?? [];
    expect(line).toMatchObject({ quantity: 600, sku: "ml" });
    expect((await receive([{ transfer_id: line?.transfer_id ?? "", quantity: 150 }])).status).toBe(200);
    expect((await kit()).held).toMatchObject([{ code: "glue", quantity: 450 }]);
    expect((await sentTo()).not_received).toMatchObject([{ code: "glue", quantity: 150 }]);
  });

  it("may be all of a delivery counted in so many units", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "glue", quantity: 900 });
    await send({ lines: [{ consumable_code: "glue", quantity: 10 }] });
    await env.DB.prepare("UPDATE consumables SET sku_size = 7 WHERE code = 'glue'").run();
    const [line] = (await kit()).deliveries[0]?.lines ?? [];
    expect((await receive([{ transfer_id: line?.transfer_id ?? "", quantity: 1500 }])).status).toBe(200);
    expect((await sentTo()).not_received).toMatchObject([{ code: "glue", quantity: 1500 }]);
  });

  it("is never more than was sent, nor another technician's delivery", async () => {
    await send();
    const line = (await kit()).deliveries[0]?.lines[1];
    const over = await receive([{ transfer_id: line?.transfer_id ?? "", quantity: 3 }]);
    expect(over.status).toBe(400);
    expect(await over.json()).toMatchObject({ error: { fields: ["not_received"] } });

    await send({}, SAMEER);
    const theirs = await env.DB.prepare("SELECT id FROM kit_deliveries WHERE technician_id = ?1")
      .bind(SAMEER)
      .first<string>("id");
    const path = `/api/tech/kit/deliveries/${theirs ?? ""}/receive`;
    expect((await job.post(path, { not_received: [] }, "event-theirs-1")).status).toBe(404);
  });
});

describe("a request for items", () => {
  beforeEach(async () => {
    await send();
    await receive();
  });

  it("is a task until ops send it, and its technician is told", async () => {
    const asked = await ask({ reason: "running_low", note: " For Friday ", items: [{ code: "glue", quantity: 2 }] });
    expect(asked.status).toBe(200);
    expect((await asked.json<Kit>()).asked).toMatchObject({
      items: [{ code: "glue", name: "Glue", unit: "ml", sku: "bottle", sku_size: 150, quantity: 300 }],
    });
    const [task, ...more] = await tasksOf("kit_request");
    expect(more).toEqual([]);
    expect(task?.facts).toMatchObject({
      technician_id: IMRAN,
      technician: "Imran Qureshi",
      reason: "running_low",
      note: "For Friday",
      items: [{ code: "glue", quantity: 300, held: 300, in_warehouse: 300, sku: "bottle", sku_size: 150 }],
    });
    // Ops close it by sending it or declining it.
    expect((await job.opsPost(`/api/tasks/kit_request/${task?.id ?? ""}/close`, { reason: "x" })).status).not.toBe(204);

    const { request } = await sentTo();
    const sent = await send({ kind: "items", request_id: request?.id, lines: LINES.slice(0, 1) });
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ request: null });
    expect((await kit()).asked).toBeNull();
    expect(await tasksOf("kit_request")).toEqual([]);
    expect((await alerts()).map((each) => each.kind).sort()).toEqual(["items_sent", "kit_sent"]);
    // Answered once.
    expect((await send({ kind: "items", request_id: request?.id, lines: LINES.slice(1) })).status).toBe(409);
  });

  it("puts the kit's count right by what is left after extra use or a spill, and only then", async () => {
    const items = [{ code: "glue", quantity: 1, left: 40 }];
    await ask({ reason: "spilled_or_broken", items });
    expect((await kit()).held).toMatchObject([{ code: "glue", quantity: 40 }]);
    const { asked } = await kit();
    await job.post(`/api/tech/kit/requests/${asked?.id ?? ""}/cancel`, undefined, "event-cancel-1");

    await ask({ reason: "running_low", items: [{ code: "glue", quantity: 1, left: 10 }] });
    expect((await kit()).held).toMatchObject([{ code: "glue", quantity: 40 }]);
  });

  it("is declined with why, which its technician is told, once", async () => {
    await ask({ reason: "other", items: [{ code: "clipper", quantity: 1 }] });
    const { request } = await sentTo();
    const path = `/api/technicians/${IMRAN}/kit/requests/${request?.id ?? ""}/decline`;
    expect((await job.opsPost(path, { reason: "" })).status).toBe(400);
    const declined = await job.opsPost(path, { reason: "Yours is under repair until Friday" });
    expect(declined.status).toBe(200);
    expect(await declined.json()).toMatchObject({ request: null });
    expect(await alerts()).toContainEqual({ kind: "request_declined", note: "Yours is under repair until Friday" });
    expect((await job.opsPost(path, { reason: "Again" })).status).toBe(409);
    expect((await job.opsPost(path.replace(IMRAN, SAMEER), { reason: "Not theirs" })).status).toBe(404);
  });

  it("takes the place of the one open, which it must name, and is asked once however often it is tried", async () => {
    const first = crypto.randomUUID();
    await ask({ id: first, reason: "other", items: [{ code: "glue", quantity: 1 }] });
    // Sent from a page that shows none open.
    const blind = await ask({ reason: "other", items: [{ code: "glue", quantity: 9 }] });
    expect(await blind.json()).toMatchObject({ error: { code: "not_changeable" } });

    const again = { id: crypto.randomUUID(), replaces: first, reason: "running_low", items: LINES_ASKED };
    for (const answer of [await ask(again), await ask(again)]) {
      expect((await answer.json<Kit>()).asked).toMatchObject({ id: again.id, reason: "running_low", note: null });
    }
    expect((await tasksOf("kit_request")).map((task) => task.id)).toEqual([again.id]);
    const requests = await env.DB.prepare("SELECT id, outcome FROM kit_requests ORDER BY rowid").all();
    expect(requests.results).toEqual([
      { id: first, outcome: "cancelled" },
      { id: again.id, outcome: null },
    ]);
    // Ops settled it meanwhile.
    await send({ kind: "items", request_id: again.id, lines: LINES.slice(0, 1) });
    const late = await ask({ replaces: again.id, reason: "other", items: LINES_ASKED });
    expect(late.status).toBe(409);
  });

  it("may give no reason, from a phone before one was asked", async () => {
    await env.DB.prepare(
      `INSERT INTO kit_requests (id, technician_id, items, requested_at)
       VALUES ('before', ?1, '[{"code":"glue","quantity":150}]', '2026-09-20T06:00:00.000Z')`,
    )
      .bind(IMRAN)
      .run();
    expect((await sentTo()).request).toMatchObject({ id: "before", reason: null, note: null });
    expect((await tasksOf("kit_request"))[0]?.facts).toMatchObject({ reason: null });
    expect((await kit()).asked).toMatchObject({ id: "before" });
  });

  it("is taken back by its technician", async () => {
    await ask({ reason: "other", items: [{ code: "glue", quantity: 1 }] });
    const { asked } = await kit();
    const cancelled = await job.post(`/api/tech/kit/requests/${asked?.id ?? ""}/cancel`, undefined, "event-cancel-1");
    expect((await cancelled.json<Kit>()).asked).toBeNull();
    expect(await tasksOf("kit_request")).toEqual([]);
  });

  describe("taken back, then wanted after all", () => {
    const restore = (id: string) => job.post(`/api/tech/kit/requests/${id}/restore`, undefined, crypto.randomUUID());
    const takenBack = async () => {
      const id = crypto.randomUUID();
      await ask({ id, reason: "running_low", note: "For Friday", items: [{ code: "glue", quantity: 2 }] });
      await job.post(`/api/tech/kit/requests/${id}/cancel`, undefined, crypto.randomUUID());
      return id;
    };
    const restores = () =>
      env.DB.prepare("SELECT COUNT(*) AS made FROM audit_log WHERE action = 'items.restore'").first<number>("made");

    it("is open again as it was, once", async () => {
      const id = await takenBack();
      const answer = await restore(id);
      expect(answer.status).toBe(200);
      expect((await answer.json<Kit>()).asked).toMatchObject({ id, items: [{ code: "glue", quantity: 300 }] });
      expect((await tasksOf("kit_request")).map((task) => task.id)).toEqual([id]);
      expect((await tasksOf("kit_request"))[0]?.facts).toMatchObject({ reason: "running_low", note: "For Friday" });

      const second = await restore(id);
      expect(second.status).toBe(404);
      expect(await second.json()).toMatchObject({ error: { code: "not_found" } });
      expect(await restores()).toBe(1);
    });

    it("stays as it is once they have asked for something else, open or answered", async () => {
      const id = await takenBack();
      const newer = crypto.randomUUID();
      await ask({ id: newer, reason: "other", items: [{ code: "glue", quantity: 1 }] });
      const refused = await restore(id);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ error: { code: "not_changeable" } });
      expect((await kit()).asked).toMatchObject({ id: newer });

      await send({ kind: "items", request_id: newer, lines: LINES.slice(0, 1) });
      expect((await restore(id)).status).toBe(409);
      expect((await kit()).asked).toBeNull();
      expect(await restores()).toBe(0);
    });

    it("is nobody else's to bring back, nor one ops declined", async () => {
      const id = await takenBack();
      await env.DB.prepare("UPDATE kit_requests SET technician_id = ?1 WHERE id = ?2").bind(SAMEER, id).run();
      expect((await restore(id)).status).toBe(404);

      const declined = crypto.randomUUID();
      await ask({ id: declined, reason: "other", items: [{ code: "glue", quantity: 1 }] });
      await job.opsPost(`/api/technicians/${IMRAN}/kit/requests/${declined}/decline`, { reason: "Enough left" });
      expect((await restore(declined)).status).toBe(404);
      const late = await job.post(`/api/tech/kit/requests/${declined}/cancel`, undefined, crypto.randomUUID());
      expect(late.status).toBe(409);
      expect(await late.json()).toMatchObject({ error: { code: "not_changeable" } });
      expect(await restores()).toBe(0);
    });
  });

  it("is refused for an item named twice, or not offered", async () => {
    for (const items of [
      [
        { code: "glue", quantity: 1 },
        { code: "glue", quantity: 1 },
      ],
      [{ code: "nothing", quantity: 1 }],
    ]) {
      const refused = await ask({ reason: "other", items });
      expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["items"] } });
    }
  });
});
