// What of a person can reach whoever places our calls (src/domain/calls/what-is-known.ts), tried against the migrated
// schema with a mark of its own in every text and number of every table, so that anything let through is seen. A column
// added to the schema is tried here without anybody naming it. Everything here is made up.

import { constants, type DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { whatItIsTold } from "../../../src/domain/calls/what-is-known.ts";
import { createLogger } from "../../../src/log.ts";
import { DETAILS, type Detail } from "../../../src/policy/call-kinds.ts";
import { PERSONAL_COLUMNS } from "../../../src/policy/personal-data.ts";
import { asD1, migratedDatabase } from "../d1-over-sqlite.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-10-05T06:00:00.000Z");
const PAST = "2026-09-01T06:00:00.000Z";
const NEXT = "2026-10-09T06:00:00.000Z";

type Value = string | number | null;
/** The marks of what somebody wrote, which goes in everyday words alone. */
const WRITTEN = new Map([
  ["staff_notes.body", "mirror"],
  ["chat_messages.text", "helmet"],
]);
/** What a row needs to be found at all: every other text and number is a mark. */
const HELD: Readonly<Record<string, Readonly<Record<string, Value>>>> = {
  people: { id: PERSON, erased_at: null, merged_into: null, not_client_at: null, client_since: null, package: "tier" },
  addresses: { replaced_at: null, created_at: PAST, pincode: "122018" },
  serviceable_pincodes: { pincode: "122018", served: 1, paused_until: null },
  appointments: { deleted_at: null, technician_draft: 0, tier: "tier" },
  technicians: { id: "tech" },
  services: { tier: "tier", kind: "first_fit" },
  hair_profiles: { product: "tier", remedies: '["minoxidil"]', attachment: "tape", created_at: PAST },
  pieces: { deleted_at: null, failed_at: null, replaced_at: null, fitted_at: PAST, replacement_due_at: NEXT },
  packages: { code: "tier" },
  current_patches: { replaced_at: null, kind: "silk", recorded_at: PAST, service_days: 30 },
  payments: { status: "captured", kind: "advance", captured_at: PAST, created_at: PAST },
  payment_links: { paid_at: null, cancelled_at: null, tier: "tier", add_on: null, add_on_appointment_id: null },
  advance_links: { paid_at: null, refused_at: null, closes_at: NEXT, created_at: PAST, tier: "tier" },
  slot_holds: { pay_at_visit: 1, state: "booked", date: "2026-10-09", type: "service" },
  custom_orders: { paid_at: PAST, refunded_at: null, product: "tier" },
  add_ons: { code: "extra" },
  appointment_add_ons: { add_on: "extra", agreed_at: PAST, removed_at: null },
  staff_notes: { taken_off_at: null, written_at: PAST },
  conversations: { id: "chat" },
  chat_messages: { conversation_id: "chat", menu: null, direction: "in", sent_at: PAST },
  outbound_messages: { created_at: PAST },
};
/** Tables ops' settings are read from, which need real ones, and those with nothing of anybody. */
const LEFT = /^(?:sqlite_|_cf|d1_|ops_settings$|flow_versions$|flow_runs$)/;

/** Letters alone, as a figure would read as a price. */
const lettersOf = (at: number): string => String(at).replace(/\d/g, (digit) => "bcdfghjklm".charAt(Number(digit)));

interface World {
  readonly db: DatabaseSync;
  /** Every mark written, and the column it is in. */
  readonly marks: ReadonlyMap<string, string>;
}

interface Column {
  readonly name: string;
  readonly type: string;
}

/** A row in every table, the person's wherever it can name one, and a visit still to come beside one that is done. */
function marked(): World {
  const db = migratedDatabase();
  db.exec("PRAGMA foreign_keys = OFF; PRAGMA ignore_check_constraints = ON");
  const named = (type: string) =>
    (db.prepare("SELECT name FROM sqlite_master WHERE type = ?1 ORDER BY name").all(type) as { name: string }[]).map(
      ({ name }) => name,
    );
  for (const name of named("trigger")) db.exec(`DROP TRIGGER "${name}"`);
  const marks = new Map<string, string>();
  const valueOf = (table: string, { name, type }: Column): Value => {
    const held = HELD[table]?.[name];
    if (held !== undefined) return held;
    if (name === "person_id" || name === "subject_id" || name.endsWith("_person_id")) return PERSON;
    if (name === "appointment_id") return "visit";
    if (name === "technician_id") return "tech";
    if (/(?:_at|_on|_until|^date|^day|^month|since)$/.test(name)) return PAST;
    const at = marks.size + 1;
    const mark = type === "TEXT" ? (WRITTEN.get(`${table}.${name}`) ?? `zq${lettersOf(at)}qz`) : 7_000_011 + at * 100;
    marks.set(String(mark), `${table}.${name}`);
    return mark;
  };
  const write = (table: string, row: Readonly<Record<string, Value>>) => {
    const names = Object.keys(row);
    const places = names.map((_, at) => `?${String(at + 1)}`).join(", ");
    db.prepare(`INSERT INTO "${table}" (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${places})`).run(
      ...Object.values(row),
    );
  };
  for (const table of named("table").filter((name) => !LEFT.test(name))) {
    db.exec(`DELETE FROM "${table}"`);
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as unknown as Column[];
    const row = Object.fromEntries(columns.map((column) => [column.name, valueOf(table, column)]));
    if (table !== "appointments") {
      write(table, row);
      continue;
    }
    write(table, { ...row, id: "visit", type: "service", status: "scheduled", window_start: NEXT, window_end: NEXT });
    const done = { type: "first_fit", status: "completed", window_start: PAST, window_end: PAST };
    write(table, { ...row, ...done, id: "done", fsm_id: "done" });
  }
  db.exec("UPDATE appointment_add_ons SET appointment_id = 'done'");
  return { db, marks };
}

const nameIn = ({ db }: World) => (db.prepare("SELECT name FROM people").get() as { name: string }).name;

async function toldOf(world: World, told: readonly Detail[], db = asD1(world.db)) {
  const to = { db, now: NOW, log: createLogger(), personId: PERSON, name: nameIn(world), callId: "a-call" };
  return whatItIsTold(to, told);
}

/** Each column whose mark is in a text, a sum of rupees read back as the paise it is. */
function columnsIn({ marks }: World, text: string): string[] {
  const words = new Set(
    [
      ...(text.match(/zq[a-z]+qz|\b(?:mirror|helmet|umbrella)\b/g) ?? []),
      ...text.replace(/[,.]/g, "").matchAll(/\d{7,}/g),
    ].map(String),
  );
  return [...marks].flatMap(([mark, column]) => (words.has(mark) ? [column] : [])).toSorted();
}

/** Everything of a person each detail may send, by the column it is in. What is not here never goes. */
const MAY_GO: Readonly<Record<Detail, readonly string[]>> = {
  first_name: ["people.name"],
  full_name: ["people.name"],
  language: [],
  lead_or_client: [],
  area: ["serviceable_pincodes.area"],
  area_served: [],
  // As they gave it; never how to get in. Its pincode is held the same as ours, so it has no mark.
  address: ["city", "flat", "floor", "landmark", "line1", "line2", "locality", "tower"].map(
    (column) => `addresses.${column}`,
  ),
  visit_day: [],
  visit_time: [],
  technician_first_name: ["technicians.name"],
  fit_date: [],
  patch_range: ["services.name"],
  service_due: [],
  hair_profile: [
    ...[
      "base_length_in",
      "base_width_in",
      "colour",
      "density_percent",
      "grey_percent",
      "norwood_stage",
      "transplant_year",
    ].map((column) => `hair_profiles.${column}`),
    "services.name",
  ],
  amount_due: ["advance_links.amount", "payment_links.amount", "slot_holds.amount"],
  last_payment: [],
  bought: ["add_ons.name", "services.name"],
  staff_notes: ["staff_notes.body"],
  chats: ["chat_messages.text"],
};

describe("what a call is told of its person, with a mark in every column", () => {
  const world = marked();

  it("tries every table that holds a person", () => {
    const tried = new Set([...world.marks.values()].map((column) => column.split(".")[0]));
    const bare = Object.keys(PERSONAL_COLUMNS).filter((table) => !tried.has(table) && !LEFT.test(table));
    expect(bare).toEqual([]);
  });

  it.each(DETAILS.map((detail) => [detail] as const))("%s alone sends its own and nothing else", async (detail) => {
    const told = await toldOf(world, [detail]);
    expect(columnsIn(world, told)).toEqual(MAY_GO[detail].toSorted());
    // Found, so that a read that failed does not pass for one that held back.
    expect(told).not.toContain("not known");
  });

  it("sends nothing that no detail holds, whatever is picked", async () => {
    const may = [...new Set(Object.values(MAY_GO).flat())].toSorted();
    expect(columnsIn(world, await toldOf(world, DETAILS))).toEqual(may);
  });

  it("sends nothing where nothing is picked, and reads nothing", async () => {
    const read: string[] = [];
    const db = asD1(world.db, (sql) => read.push(sql));
    expect(await toldOf(world, [], db)).toBe("");
    expect(read).toEqual([]);
  });

  it("never reads their skin and allergies", async () => {
    const read = new Set<string>();
    const { db } = marked();
    db.setAuthorizer((action, table, column) => {
      if (action === constants.SQLITE_READ) read.add(`${String(table)}.${String(column)}`);
      return constants.SQLITE_OK;
    });
    await toldOf({ ...world, db }, DETAILS);
    expect(read).toContain("hair_profiles.colour");
    expect(read).not.toContain("hair_profiles.skin_and_allergies");
  });
});
