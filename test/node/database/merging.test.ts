// Two records merged against the migrated schema (src/domain/merging): every table holding a client's rows has a rule,
// so one added to the schema fails here until it is decided what a merge does with it.

import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { reachedSinceSql, STAYS } from "../../../src/domain/merging/merge-records.ts";
import { asD1, migratedDatabase } from "../d1-over-sqlite.ts";

const KEPT = "11111111-1111-4111-8111-111111111111";
const MERGED = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-13T09:30:00.000Z");
const MERGING = {
  kept: KEPT,
  merged: MERGED,
  actor: { kind: "staff", id: "asha@maneman.in" },
  requestId: "r",
  now: NOW,
} as const;
const PERSON_COLUMNS = ["person_id", "referred_person_id"];

interface Column {
  readonly name: string;
  readonly type: string;
  readonly notnull: number;
  readonly dflt_value: string | null;
  readonly pk: number;
}

const columnsOf = (db: DatabaseSync, table: string) =>
  db.prepare(`PRAGMA table_info("${table}")`).all() as unknown as Column[];

/** Every table with a column naming a person, and that column. */
function tablesOfPeople(db: DatabaseSync): readonly (readonly [string, string])[] {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as {
    name: string;
  }[];
  return tables.flatMap(({ name }) =>
    columnsOf(db, name)
      .filter((column) => PERSON_COLUMNS.includes(column.name))
      .map((column) => [name, column.name] as const),
  );
}

function withBoth(db: DatabaseSync): void {
  const add = db.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, ?4)");
  add.run(KEPT, "2026-12-01T06:30:00.000Z", "+919810000001", "Arjun Mehta");
  add.run(MERGED, "2026-11-28T06:30:00.000Z", "+919876540012", "Arjun M");
}

/** The columns that no two rows of the table may share, whoever they are about. */
function keysOf(db: DatabaseSync, table: string, personColumn: string): Set<string> {
  const indexes = db.prepare(`PRAGMA index_list("${table}")`).all() as { name: string; unique: number }[];
  const keys = indexes
    .filter((index) => index.unique === 1)
    .map((index) => (db.prepare(`PRAGMA index_info("${index.name}")`).all() as { name: string }[]).map((c) => c.name))
    .filter((columns) => !columns.includes(personColumn));
  return new Set(keys.map((columns) => columns.at(-1) ?? ""));
}

/** What a table's own trigger asks of a row beside what its type says. */
const ASKED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  appointments: {
    type: "consultation",
    status: "scheduled",
    window_start: "2026-12-20T06:30:00.000Z",
    window_end: "2026-12-20T07:30:00.000Z",
  },
};

/**
 * A row of `table` about the person, every column it must have filled by its type alone: what its CHECKs and its other
 * foreign keys ask is no part of a merge. What no two rows may share is each person's own; the rest is the same for
 * both records, so whatever a client may have but one of clashes.
 */
function fill(db: DatabaseSync, table: string, personColumn: string, person: string): void {
  const columns = columnsOf(db, table);
  const keys = keysOf(db, table, personColumn);
  const rowid = columns.filter((column) => column.pk > 0).length === 1;
  const values = new Map<string, SQLInputValue>(Object.entries(ASKED[table] ?? {}));
  for (const { name, type, notnull, dflt_value, pk } of columns) {
    if (values.has(name) || (type === "INTEGER" && pk === 1 && rowid)) continue;
    if (name === personColumn) values.set(name, person);
    else if (name === "id" || keys.has(name))
      values.set(name, type === "INTEGER" ? (person.codePointAt(0) ?? 0) : person);
    else if (pk > 0 || (notnull === 1 && dflt_value === null)) values.set(name, type === "TEXT" ? "2026-12-01" : 1);
  }
  const names = [...values.keys()];
  db.prepare(
    `INSERT INTO "${table}" (${names.join(", ")}) VALUES (${names.map((_, at) => `?${String(at + 1)}`).join(", ")})`,
  ).run(...values.values());
}

/** The two kinds of invite, a client's and a partner's: nobody came by both (../../../src/domain/referrals/channels.ts). */
const INVITES = ["referral_attributions", "channel_attributions"] as const;

/** The keys a client has but one row of, each of which the merge settles where both records have one. */
const SETTLED = [
  "audience_members (person_id, platform)",
  "care_owners (person_id)",
  "channel_attributions (referred_person_id)",
  "client_app_alerts (person_id, once_key)",
  "consultation_requests (person_id, requested_date, requested_window)",
  "credit_ledger (person_id, source_kind, source_id) where kind = 'grant'",
  "crm_contact_updates (person_id)",
  "current_patches (person_id) where replaced_at IS NULL",
  "erasure_follow_ups (person_id)",
  "first_fit_requests (person_id)",
  "last_visits (person_id)",
  "lead_follow_ups (person_id)",
  "lead_owners (person_id)",
  "made_to_order_asks (person_id, kind, tier) where settled_at IS NULL",
  "own_patch_acceptances (person_id)",
  "person_attribution (person_id)",
  "referral_attributions (referred_person_id)",
  "referral_codes (person_id)",
  "tryon_jobs (person_id) where kept_at IS NOT NULL",
  "usage_cohort_members (cohort_id, person_id) where left_at IS NULL",
  "usage_cohort_members (cohort_id, person_id, joined_at)",
  "usage_keys (person_id)",
  "waitlist_entries (city, person_id) where pincode IS NULL",
  "waitlist_entries (pincode, person_id)",
];

/** Those in the schema, as "table (columns) where", for the open ones alone where that is said. */
function keysOfOneClient(db: DatabaseSync): string[] {
  return tablesOfPeople(db).flatMap(([table, person]) => {
    const unique = db.prepare(`SELECT name FROM pragma_index_list(?1) WHERE "unique" = 1`).all(table);
    return unique.flatMap(({ name }) => {
      const columns = db.prepare("SELECT name FROM pragma_index_info(?1)").all(String(name));
      const key = columns.map((column) => String(column.name));
      if (!key.includes(person)) return [];
      const made = db.prepare("SELECT sql FROM sqlite_master WHERE name = ?1").get(String(name));
      const where = / WHERE (.+)$/s.exec(String(made?.sql ?? ""))?.[1];
      return [`${table} (${key.join(", ")})${where === undefined ? "" : ` where ${where}`}`];
    });
  });
}

/** A row in every table but `without`, for each of the people, with the schema's CHECKs and foreign keys aside while they are made. */
function filled(people: readonly string[], without: (typeof INVITES)[number]): DatabaseSync {
  const db = migratedDatabase();
  withBoth(db);
  db.exec("PRAGMA ignore_check_constraints = ON; PRAGMA foreign_keys = OFF;");
  for (const [table, column] of tablesOfPeople(db)) {
    if (table === without) continue;
    for (const person of people) if (heldBy(db, [table, column], person) === 0) fill(db, table, column, person);
  }
  // Filled with no pincode, a place on the waitlist is one by city, which an address ends (the waitlist's own tests).
  db.exec("UPDATE waitlist_entries SET pincode = '560038'");
  db.exec("PRAGMA ignore_check_constraints = OFF; PRAGMA foreign_keys = ON;");
  return db;
}

/** What the hourly pass leaves: the CRM is owed the kept record's changes by whoever writes them. */
const LEFT_TO_OTHERS = ["crm_contact_updates"];

const heldBy = (db: DatabaseSync, [table, column]: readonly [string, string], person: string): number =>
  (db.prepare(`SELECT COUNT(*) AS held FROM "${table}" WHERE ${column} = ?1`).get(person) as { held: number }).held;

/** The tables that still hold a row of the person's. */
const tablesOf = (db: DatabaseSync, person: string): string[] =>
  tablesOfPeople(db).flatMap(([table, column]) => (heldBy(db, [table, column], person) > 0 ? [table] : []));

describe("merging two records", () => {
  it.each(INVITES)(
    "passes every row on to the one kept, but those said to stay, for a client without %s",
    async (without) => {
      const db = filled([MERGED], without);
      expect(await mergeClients(asD1(db), MERGING)).toBe("merged");
      expect(tablesOf(db, MERGED)).toEqual(Object.keys(STAYS).sort());
    },
  );

  // A column added to one of these is named in its rule, or could be written over.
  it.each([
    ["consents", []],
    ["credit_ledger", []],
    ["terms_acceptances", []],
    ["usage_choices", []],
    // Priced, then taken off, once each.
    ["discount_code_uses", ["amount_off", "removed_at"]],
  ] as const)(
    "leaves %s written once: the client alone changes, to the one kept, and a row put back as it was passes",
    async (table, later) => {
      const db = filled([MERGED], "channel_attributions");
      db.exec("PRAGMA ignore_check_constraints = ON; PRAGMA foreign_keys = OFF;");
      const passes = (set: string) => {
        try {
          db.exec(`UPDATE ${table} SET ${set}`);
          return true;
        } catch {
          return false;
        }
      };
      const columns = columnsOf(db, table).map((column) => column.name);
      expect(columns.filter((column) => passes(`${column} = 'another'`))).toEqual(later);
      expect(passes(columns.map((column) => `${column} = ${column}`).join(", "))).toBe(true);
      expect(await mergeClients(asD1(db), MERGING)).toBe("merged");
      expect(heldBy(db, [table, "person_id"], KEPT)).toBe(1);
    },
  );

  // Two rows of one key fail the merge whole, so a key the schema adds is settled in merge-records.ts, then added above.
  it("has settled every key a client has but one of", () => {
    expect(keysOfOneClient(migratedDatabase()).sort()).toEqual(SETTLED);
  });

  // A table the merge moves and the pass does not look in would keep what reached it late.
  it("is looked at again for a row of any kind it moves or ends, and for none when it is done", async () => {
    const mergedWith = async (people: readonly string[]) => {
      const db = filled(people, "channel_attributions");
      await mergeClients(asD1(db), MERGING);
      return { db, reached: () => db.prepare(`SELECT ${reachedSinceSql("?1")} AS since`).get(MERGED)?.since === 1 };
    };
    expect((await mergedWith([MERGED])).reached()).toBe(false);

    const { db, reached } = await mergedWith([]);
    db.exec("PRAGMA ignore_check_constraints = ON; PRAGMA foreign_keys = OFF;");
    const stays = [...Object.keys(STAYS), "referral_codes", ...LEFT_TO_OTHERS];
    const unseen = tablesOfPeople(db).filter(([table, column]) => {
      if (stays.includes(table)) return false;
      db.exec("SAVEPOINT one");
      fill(db, table, column, MERGED);
      const seen = reached();
      db.exec("ROLLBACK TO one; RELEASE one");
      return !seen;
    });
    expect(unseen).toEqual([]);
  });

  it("goes through where each record has a row of everything", async () => {
    const db = filled([KEPT, MERGED], "channel_attributions");
    expect(await mergeClients(asD1(db), MERGING)).toBe("merged");
    const all = tablesOfPeople(db).map(([table]) => table);
    expect(tablesOf(db, KEPT)).toEqual(all.filter((table) => table !== "channel_attributions"));
    // Each has a code of their own, already shared: the one let go still finds the client.
    expect(tablesOf(db, MERGED)).toEqual([...Object.keys(STAYS), "referral_codes"].sort());
  });
});
