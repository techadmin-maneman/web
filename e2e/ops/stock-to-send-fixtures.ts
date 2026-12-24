// Stock's "To send" as its browser tests see it (stock-to-send.e2e.ts): fourteen items short, one of each kind of row. A
// need split between a transfer and an order, one from another kit, one no supplier lists, an order that comes too late,
// and three on their way, two of them late.

import type { Page } from "@playwright/test";
import { answer, json, STOCK, type Answers, type OpsReply } from "./fixtures.ts";

type Reply = OpsReply<"/api/stock/to-send">;
type Move = Reply["moves"][number];
type Item = OpsReply<"/api/stock">["consumables"][number];

export const TODAY = STOCK.today;
export const FIT_CLIENT = "e2e00000-0000-4000-8000-0000000000c1";

const item = (code: string, name: string, more: Partial<Item> = {}): Item => ({
  code,
  name,
  unit: "piece",
  tool: false,
  sku: "piece",
  sku_size: 1,
  retired: false,
  hair_system: false,
  reorder_kit: null,
  reorder_central: null,
  reorder_store: null,
  ...more,
});
const bottle = (size: number) => ({ unit: "ml", sku: "bottle", sku_size: size });
const patch = (code: string, made: string) => item(code, `Mane Man ${made}`, { hair_system: true });
const consumables = [
  item("glue", "Bonding glue", bottle(100)),
  item("solvent", "Solvent", bottle(500)),
  item("tape", "Tape strips", { unit: "strip", sku: "strip" }),
  item("scalp", "Scalp protector", bottle(50)),
  item("primer", "Skin primer", bottle(30)),
  item("wipes", "Alcohol wipes", { unit: "wipe", sku: "pack", sku_size: 50 }),
  item("shampoo", "Shampoo sachet", { unit: "sachet", sku: "sachet" }),
  item("conditioner", "Conditioner sachet", { unit: "sachet", sku: "sachet" }),
  item("blades", "Razor blades", { unit: "blade", sku: "pack", sku_size: 10 }),
  item("knot", "Knot sealer", bottle(60)),
  patch("active", "Active · 7 × 5 in · #1B · 0% grey · 120% density"),
  patch("active8", "Active · 8 × 6 in · #1 · 5% grey · 120% density"),
  patch("essential", "Essential · 10 × 8 in · #1B · 20% grey · 100% density"),
  patch("signature", "Signature · 8 × 6 in · #2 · 10% grey · 110% density"),
];

type Place = OpsReply<"/api/stock">["places"][number];
const place = (id: string, kind: Place["kind"], name: string, city: string | null): Place => ({
  id,
  kind,
  name,
  parent_id: id === "central" ? null : "central",
  zone: city === null ? null : "NCR",
  city,
  active: true,
  delivery_address: null,
});
const PLACES = {
  central: place("central", "warehouse", "National warehouse", null),
  gurgaon: place("gurgaon", "stockroom", "Gurgaon stockroom", "Gurgaon"),
  delhi: place("delhi", "stockroom", "Delhi stockroom", "Delhi"),
  karan: place("karan", "kit", "Karan Vohra", "Gurgaon"),
  deepak: place("deepak", "kit", "Deepak Nair", "Gurgaon"),
  rohit: place("rohit", "kit", "Rohit Sinha", "Delhi"),
  imran: place("imran", "kit", "Imran Sheikh", "Delhi"),
  vivek: place("vivek", "kit", "Vivek Arora", "Noida"),
  nitin: place("nitin", "kit", "Nitin Bose", "Noida"),
};
type At = keyof typeof PLACES;
const named = (at: At) => ({ id: at, name: PLACES[at].name });

const HAIR = { id: "hair", name: "Example Hair Works" };
export const SALON = { id: "salon", name: "Example Salon Supplies" };
const BY = "asha.menon@example.com";

/** What it is short by: held, of what the visits need, there or in all its city. */
export const short = (has: number, uses: number, city: string | null = null): Move["need"] => ({
  of: city === null ? "place" : "city",
  city,
  has,
  uses,
});

export const move = (code: string, to: At, amount: number, needed_on: string | null, more: Partial<Move>): Move => ({
  id: `${code}/${to}/${more.from?.id ?? "order"}`,
  consumable_code: code,
  kind: "transfer",
  from: null,
  supplier: null,
  to: named(to),
  amount,
  there: null,
  needed_on,
  need: null,
  lead_days: null,
  good_on: null,
  sent: null,
  order: null,
  kept_back: null,
  ...more,
});
/** A transfer, with what is there when its turn comes. */
export const from = (at: At, there: number, need: Move["need"]): Partial<Move> => ({ from: named(at), there, need });
export const orderFrom = (supplier: Move["supplier"], lead_days: number | null, need: Move["need"]): Partial<Move> => ({
  kind: "order",
  supplier,
  lead_days,
  need,
});

export const LATE_TRANSFER = "e2e00000-0000-4000-8000-0000000000d1";
export const TODAYS_TRANSFER = "e2e00000-0000-4000-8000-0000000000d2";
export const LATE_ORDER = "e2e00000-0000-4000-8000-0000000000e1";

const lateTape = move("tape", "rohit", 20, "2027-09-21", {
  ...from("central", 0, short(3, 20)),
  there: null,
  sent: { transfer_id: LATE_TRANSFER, at: "2027-09-16T06:00:00.000Z", by: BY },
});
const sentShampoo = move("shampoo", "delhi", 50, null, {
  from: named("central"),
  sent: { transfer_id: TODAYS_TRANSFER, at: "2027-09-21T05:00:00.000Z", by: BY },
});

export const TO_SEND = {
  read_at: `${TODAY}T06:30:00.000Z`,
  days: 28,
  moves: [
    move("glue", "karan", 100, "2027-09-21", from("gurgaon", 200, short(10, 90))),
    move("glue", "deepak", 100, "2027-09-23", from("gurgaon", 100, short(20, 110))),
    move("glue", "vivek", 100, "2027-09-24", from("central", 1800, short(0, 90))),
    move("glue", "gurgaon", 300, "2027-10-02", from("central", 1700, short(230, 520, "Gurgaon"))),
    lateTape,
    move("tape", "nitin", 18, "2027-09-27", from("central", 620, short(6, 24))),
    move("solvent", "rohit", 500, "2027-09-22", from("delhi", 500, short(60, 120))),
    move("primer", "imran", 30, "2027-09-23", from("central", 240, short(5, 20))),
    move("active", "delhi", 2, "2027-09-24", from("central", 5, short(0, 2, "Delhi"))),
    move("wipes", "delhi", 100, "2027-09-24", from("central", 1000, short(20, 96, "Delhi"))),
    move("scalp", "delhi", 150, "2027-09-25", from("gurgaon", 150, short(0, 500, "Delhi"))),
    move("scalp", "delhi", 350, "2027-10-07", orderFrom(SALON, 14, short(0, 500, "Delhi"))),
    move("shampoo", "deepak", 12, "2027-09-25", from("gurgaon", 60, short(2, 14))),
    sentShampoo,
    move("essential", "gurgaon", 2, "2027-09-27", {
      ...orderFrom(HAIR, null, short(0, 2, "Gurgaon")),
      order: {
        id: LATE_ORDER,
        number: 412,
        state: "sent",
        expected_on: "2027-09-17",
        drafted_by: BY,
        drafted_at: "2027-09-01T06:00:00.000Z",
      },
    }),
    move("signature", "delhi", 1, "2027-09-29", from("deepak", 1, short(0, 1, "Delhi"))),
    move("conditioner", "gurgaon", 100, "2027-10-01", orderFrom(SALON, 7, short(4, 24, "Gurgaon"))),
    move("blades", "vivek", 10, "2027-10-04", from("central", 200, short(4, 12))),
    move("active8", "gurgaon", 1, "2027-10-07", orderFrom(HAIR, 21, short(0, 1, "Gurgaon"))),
    move("knot", "gurgaon", 60, "2027-10-12", orderFrom(null, null, short(0, 60, "Gurgaon"))),
  ],
  refills: [],
  unmatched: [
    {
      appointment_id: "e2e00000-0000-4000-8000-0000000000f1",
      person_id: FIT_CLIENT,
      type: "first_fit",
      window_start: "2027-09-29T05:30:00.000Z",
      city: "Delhi",
      why: "no_profile",
    },
  ],
  enough: 3,
} satisfies Reply;

/** What one city's staff are told: their own need, and no order, supplier or stock figure of a place out of reach. */
const KEPT = { from: null, supplier: null, amount: null, there: null, need: short(4, 24, "Gurgaon") };
export const ONE_CITY = {
  ...TO_SEND,
  moves: [
    move("glue", "karan", 100, "2027-09-21", from("gurgaon", 200, short(10, 90))),
    move("glue", "gurgaon", 300, "2027-10-02", { from: named("central"), need: short(230, 520, "Gurgaon") }),
    { ...move("conditioner", "central", 0, "2027-09-22", KEPT), id: "a", kind: "order", kept_back: "on_order" },
    { ...move("conditioner", "central", 0, "2027-10-01", KEPT), id: "b", kind: "order", kept_back: "to_order" },
    { ...move("blades", "central", 0, "2027-10-04", KEPT), id: "c", kind: "order", kept_back: "to_order" },
    { ...move("knot", "central", 0, "2027-10-12", KEPT), id: "d", kind: "order" },
  ],
  unmatched: [],
} satisfies Reply;

const inTransit = ({ consumable_code, amount, from: left, to, sent }: Move) =>
  sent === null || left === null || to === null
    ? []
    : [
        {
          id: sent.transfer_id,
          consumable_code,
          quantity: amount ?? 0,
          from: left.id,
          to: to.id,
          sent_at: sent.at,
          sent_by: sent.by ?? "",
        },
      ];

/** What each place a transfer leaves holds: what is there at the first one's turn. */
const holdings = TO_SEND.moves
  .filter(({ from: left, there }, index, all) =>
    left === null || there === null
      ? false
      : all.findIndex((each) => each.from?.id === left.id && each.consumable_code === all[index]?.consumable_code) ===
        index,
  )
  .map(({ consumable_code, from: left, there }) => ({
    consumable_code,
    place_id: left?.id ?? "",
    quantity: there ?? 0,
    low: false,
    counted_at: null,
    reserved: 0,
    free: there ?? 0,
    lots: [],
  }));

export const SHORT_STOCK = {
  ...STOCK,
  consumables,
  places: Object.values(PLACES),
  holdings,
  movements: [],
  in_transit: TO_SEND.moves.flatMap(inTransit),
  cities: ["Gurgaon", "Delhi", "Noida"],
} satisfies OpsReply<"/api/stock">;

/** Stock opened on To send, on the fake's own day. */
export async function openToSend(page: Page, extra: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(`${TODAY}T06:30:00.000Z`);
  await answer(page, {
    "GET /api/stock": json(SHORT_STOCK),
    "GET /api/stock/to-send": json(TO_SEND),
    ...extra,
  });
  await page.goto("/stock");
}
