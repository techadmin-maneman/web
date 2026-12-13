import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RESTORE_GROUPS } from "../../../scripts/lib/restore-groups.ts";
import { rowTypes } from "../../../scripts/lib/row-types.ts";
import { DAY_VALUED_AT, migratedTables, schemaDoc } from "../../../scripts/lib/schema-doc.ts";
import { PURPOSES } from "../../../scripts/lib/schema-purposes.ts";

const migration = (name: string, sql: string) => ({ name, sql });

describe("reading the schema from the migrations", () => {
  const tables = migratedTables([
    migration("0001_people.sql", "CREATE TABLE people (id TEXT PRIMARY KEY, mobile TEXT NOT NULL UNIQUE);"),
    migration(
      "0002_leads.sql",
      [
        "CREATE TABLE leads (id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id), state TEXT NOT NULL DEFAULT 'new', created_at TEXT);",
        "CREATE INDEX leads_waiting ON leads (created_at) WHERE state = 'new';",
      ].join("\n"),
    ),
    migration("0003_people_name.sql", "ALTER TABLE people ADD COLUMN name TEXT;"),
  ]);

  it("names each table with the migration that made it and those that changed it", () => {
    expect(tables.map((table) => [table.name, table.createdIn, table.changedIn])).toEqual([
      ["leads", "0002_leads.sql", []],
      ["people", "0001_people.sql", ["0003_people_name.sql"]],
    ]);
  });

  it("reads each column's type, whether it may be empty, its default and its key", () => {
    const leads = tables.find((table) => table.name === "leads");
    expect(leads?.columns).toEqual([
      { name: "id", type: "TEXT", notNull: false, defaultValue: null, primaryKey: true, references: null, note: "" },
      {
        name: "person_id",
        type: "TEXT",
        notNull: true,
        defaultValue: null,
        primaryKey: false,
        references: "people.id",
        note: "",
      },
      {
        name: "state",
        type: "TEXT",
        notNull: true,
        defaultValue: "'new'",
        primaryKey: false,
        references: null,
        note: "",
      },
      {
        name: "created_at",
        type: "TEXT",
        notNull: false,
        defaultValue: null,
        primaryKey: false,
        references: null,
        note: "",
      },
    ]);
  });

  it("carries what the migrations say a column holds: on its line, above it, or above the ALTER that adds it", () => {
    const [notes] = migratedTables([
      migration(
        "0001_notes.sql",
        [
          "CREATE TABLE notes (",
          "  id TEXT PRIMARY KEY,",
          "  amount_paise INTEGER NOT NULL, -- what the client paid, in paise",
          "  -- When it was sent, as an instant.",
          "  sent_at TEXT",
          ");",
          "-- The day it falls due, in India.",
          "ALTER TABLE notes ADD COLUMN due_date TEXT;",
          "ALTER TABLE notes RENAME COLUMN sent_at TO posted_at;",
        ].join("\n"),
      ),
    ]);
    expect(notes?.columns.map((column) => [column.name, column.note])).toEqual([
      ["id", ""],
      ["amount_paise", "what the client paid, in paise"],
      ["posted_at", "When it was sent, as an instant."],
      ["due_date", "The day it falls due, in India."],
    ]);
  });

  it("reads each index, whether it is unique, and a partial one's condition", () => {
    const [leads, people] = tables;
    expect(leads?.indexes).toEqual([
      { name: "leads_waiting", unique: false, columns: ["created_at"], descending: [], where: "state = 'new'" },
    ]);
    expect(people?.indexes).toEqual([
      { name: "(unique)", unique: true, columns: ["mobile"], descending: [], where: null },
    ]);
  });
});

describe("an index", () => {
  it("says which of its columns it holds the greatest first", () => {
    const sql = "CREATE TABLE t (a TEXT, b TEXT); CREATE INDEX t_newest ON t (a, b DESC);";
    expect(migratedTables([migration("0001_t.sql", sql)])[0]?.indexes).toEqual([
      { name: "t_newest", unique: false, columns: ["a", "b"], descending: ["b"], where: null },
    ]);
  });
});

describe("the repository's schema", () => {
  const migrations = readdirSync("migrations")
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => migration(name, readFileSync(`migrations/${name}`, "utf8")));
  const tables = migratedTables(migrations);

  it("gives every table a line saying what it holds, and no line to a table that is gone", () => {
    const names = tables.map((table) => table.name);
    expect(names.filter((name) => PURPOSES[name] === undefined)).toEqual([]);
    expect(Object.keys(PURPOSES).filter((name) => !names.includes(name))).toEqual([]);
  });

  it("says what a restore undoes for every table, and names no table that is gone", () => {
    const names = tables.map((table) => table.name);
    const grouped = new Set(RESTORE_GROUPS.flatMap((group) => group.tables));
    expect(names.filter((name) => !grouped.has(name))).toEqual([]);
    expect([...grouped].filter((name) => !names.includes(name))).toEqual([]);
  });

  it("names only columns that exist as the _at columns that hold a day", () => {
    for (const column of Object.keys(DAY_VALUED_AT)) {
      const [table, name] = column.split(".");
      expect(
        tables.find((each) => each.name === table)?.columns.map((each) => each.name),
        column,
      ).toContain(name);
    }
  });

  it("keeps every _date column as text, a day written YYYY-MM-DD", () => {
    const dates = tables.flatMap((table) => table.columns.filter((column) => column.name.endsWith("_date")));
    expect(dates.length).toBeGreaterThan(3);
    for (const column of dates) expect(column.type, column.name).toBe("TEXT");
  });

  it("is docs/schema.md as npm run schema writes it", () => {
    expect(readFileSync("docs/schema.md", "utf8")).toBe(schemaDoc(tables));
  });

  it("gives each table's row type in src/lib/rows.ts as npm run schema writes it", () => {
    expect(readFileSync("src/lib/rows.ts", "utf8")).toBe(rowTypes(tables));
  });
});
