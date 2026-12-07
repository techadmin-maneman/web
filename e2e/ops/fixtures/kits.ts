// Technicians' tools, the kit templates that fill their kits, and what they were sent
// (docs/decisions/0378-tools-and-kits.md). The technicians are the roster's own (./technicians.ts); the figures are made
// up to show each state once.

import type { OpsReply } from "../answer.ts";

const WAREHOUSE = { id: "central", kind: "warehouse", name: "National warehouse" } as const;
const ROOM = { id: "e2e00000-0000-4000-8000-0000000000aa", kind: "stockroom", name: "Gurgaon stockroom" } as const;
const IMRAN = { id: "88000000-0000-4000-8000-000000000001", kind: "kit", name: "Imran Qureshi" } as const;
const SANDEEP = { id: "88000000-0000-4000-8000-000000000002", kind: "kit", name: "Sandeep Yadav" } as const;

type Tools = OpsReply<"/api/tools">;
type Tool = Tools["tools"][number];

const CLIPPER = { code: "clipper", name: "Cordless clipper", cost: 6_00_000 } as const;
const DRYER = { code: "dryer", name: "Hair dryer", cost: 3_00_000 } as const;

function tool(
  number: number,
  { code, name, cost }: typeof CLIPPER | typeof DRYER,
  status: Tool["status"],
  place: Tool["place"],
): Tool {
  return {
    id: `unit-${String(number)}`,
    label: `T-000${String(number)}`,
    code,
    name,
    status,
    place,
    bought_on: "2027-09-02",
    cost,
    moved_at: "2027-09-04T06:00:00.000Z",
  };
}

export const TOOLS = {
  tools: [
    tool(4, DRYER, "in_repair", WAREHOUSE),
    tool(5, DRYER, "on_its_way", IMRAN),
    tool(6, DRYER, "not_received", SANDEEP),
    tool(1, CLIPPER, "in_use", IMRAN),
    tool(2, CLIPPER, "spare", WAREHOUSE),
    tool(3, CLIPPER, "missing", SANDEEP),
    tool(7, CLIPPER, "lost", SANDEEP),
    tool(8, CLIPPER, "retired", WAREHOUSE),
  ],
  items: [DRYER, CLIPPER],
  places: [WAREHOUSE, ROOM, IMRAN, SANDEEP],
  today: "2027-09-21",
  max_added: 50,
  max_cost: 10_00_000_00,
} satisfies Tools;

/** The tools as listed, but for the one changed. */
export const toolsWith = (label: string, changed: Partial<Tool>): Tools => ({
  ...TOOLS,
  tools: TOOLS.tools.map((each) => (each.label === label ? { ...each, ...changed } : each)),
});

const CLIPPER_IN_USE = tool(1, CLIPPER, "in_use", IMRAN);

/** Imran's clipper: bought on an order, issued in their kit, received and checked. */
export const TOOL_RECORD = {
  tool: CLIPPER_IN_USE,
  purchase: { supplier: "Kesh Supplies", order: 9 },
  history: [
    { at: "2027-09-02T06:00:00.000Z", what: "held", place: WAREHOUSE, template: null, note: null },
    { at: "2027-09-03T06:00:00.000Z", what: "in_transit", place: IMRAN, template: "Starter kit", note: null },
    { at: "2027-09-04T06:00:00.000Z", what: "held", place: IMRAN, template: null, note: null },
    { at: "2027-09-20T06:00:00.000Z", what: "checked", place: null, template: null, note: null },
  ],
} satisfies OpsReply<"/api/tools/{id}">;

const item = (code: string, name: string, sku: string, size: number, cost: number) => ({
  code,
  name,
  unit: size === 1 ? sku : "ml",
  sku,
  sku_size: size,
  sku_cost: cost,
  tool: false,
  offered: true,
});

/** An item as a technician's request or delivery names it. */
const named = ({ code, name, unit, sku, sku_size }: ReturnType<typeof item>) => ({ code, name, unit, sku, sku_size });

const GLUE = item("bonding_glue", "Bonding glue", "bottle", 100, 90_000);
const SOLVENT = item("solvent", "Solvent", "bottle", 100, 50_000);
const GLOVES = item("gloves", "Gloves", "box", 1, 30_000);

const asTool = ({ code, name, cost }: typeof CLIPPER | typeof DRYER) => ({
  ...item(code, name, "piece", 1, cost),
  tool: true,
});

export const STARTER = "7e000000-0000-4000-8000-000000000001";
export const SENIOR = "7e000000-0000-4000-8000-000000000002";

/** Two templates: one that sends what the warehouse holds, and one that asks for more glue than it does. */
export const KITS = {
  templates: [
    {
      id: SENIOR,
      name: "Senior kit",
      lines: [
        { consumable_code: "clipper", quantity: 1 },
        { consumable_code: "bonding_glue", quantity: 4 },
      ],
      technicians: [],
    },
    {
      id: STARTER,
      name: "Starter kit",
      lines: [
        { consumable_code: "clipper", quantity: 1 },
        { consumable_code: "dryer", quantity: 1 },
        { consumable_code: "bonding_glue", quantity: 2 },
        { consumable_code: "gloves", quantity: 1 },
      ],
      technicians: [{ id: IMRAN.id, name: IMRAN.name }],
    },
  ],
  items: [GLUE, GLOVES, asTool(DRYER), SOLVENT, asTool(CLIPPER)],
  places: [WAREHOUSE, ROOM],
  held: [
    { place_id: "central", consumable_code: "clipper", quantity: 2 },
    { place_id: "central", consumable_code: "dryer", quantity: 2 },
    { place_id: "central", consumable_code: "bonding_glue", quantity: 3 },
    { place_id: "central", consumable_code: "gloves", quantity: 12 },
    { place_id: "central", consumable_code: "solvent", quantity: 5 },
    { place_id: ROOM.id, consumable_code: "solvent", quantity: 1 },
  ],
  joiners: [
    { id: "88000000-0000-4000-8000-000000000003", name: "Faizan Ali" },
    { id: SANDEEP.id, name: SANDEEP.name },
  ],
  max_quantity: 999,
} satisfies OpsReply<"/api/kit-templates">;

type Items = OpsReply<"/api/technicians/{id}/kit">;

/** Tools as one city's staff read them: at no cost. */
export const uncosted = (tools: readonly Tool[]): Tool[] => tools.map((each) => ({ ...each, cost: null }));

/** The templates as one city's staff read them. */
export const KITS_UNCOSTED: OpsReply<"/api/kit-templates"> = {
  ...KITS,
  items: KITS.items.map((each) => ({ ...each, sku_cost: null })),
};

/** A technician with no kit yet. */
export const NO_ITEMS = { has_kit: false, request: null, not_received: [], coming: [], tools: [] } satisfies Items;

export const REQUEST = "7e000000-0000-4000-8000-0000000000a1";

/** Imran: their kit theirs, two items asked for, and a dryer and some gloves of a kit that did not come. */
export const THEIR_ITEMS = {
  has_kit: true,
  request: {
    id: REQUEST,
    requested_at: "2027-09-21T05:10:00.000Z",
    reason: "used_extra",
    note: "Two long refits",
    items: [
      { ...named(GLUE), quantity: 100, held: 40 },
      { ...named(SOLVENT), quantity: 200, held: 0 },
    ],
  },
  not_received: [
    {
      transfer_id: "tr-dryer",
      ...named(asTool(DRYER)),
      label: "T-0006",
      quantity: 1,
      kind: "kit",
      template: "Starter kit",
      sent_at: "2027-09-18T06:00:00.000Z",
      sent_again: false,
      back_to: WAREHOUSE,
    },
    {
      transfer_id: "tr-gloves",
      ...named(GLOVES),
      label: null,
      quantity: 2,
      kind: "items",
      template: null,
      sent_at: "2027-09-19T06:00:00.000Z",
      sent_again: false,
      // Sent from a place outside the caller's cities.
      back_to: null,
    },
  ],
  coming: [],
  tools: [
    { ...tool(6, DRYER, "not_received", IMRAN) },
    { ...tool(5, DRYER, "on_its_way", IMRAN) },
    { ...tool(1, CLIPPER, "in_use", IMRAN) },
  ],
} satisfies Items;
