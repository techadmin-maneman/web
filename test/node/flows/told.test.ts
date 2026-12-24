// Every write that changes what a flow asks of a client tells the flows (docs/decisions/0440-flows-move-by-events.md): by
// a trigger on the table, or, for an order's own changes, in the code's batch.

import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { wroteAtSql } from "../../../src/domain/flows/open-runs.ts";
import type { Pass } from "../../../src/domain/flows/pass.ts";
import { databaseThrough } from "../database/migrations.ts";
import { SOURCES } from "./sources.ts";

const db = databaseThrough();
const pass = { now: new Date("2026-03-03T12:45:00.000Z"), valueOf: () => 1 } as unknown as Pass;

/** Read by the facts, and no change of a client by itself. */
const NOT_TOLD: Readonly<Record<string, string>> = {
  outbound_messages: "what went out is asked by the message as it goes",
  pieces:
    "when the next service falls due, and whether a consultation and fit in one visit fitted them: each pass asks both as they stand",
  packages: "when the next service falls due, the same",
  people: "a merge has a trigger of its own, an erasure ends the runs, and a new number changes no answer",
};
/** Set once, or by a write that sets a column told of with it. */
const SET_ONCE = new Set([
  "id",
  "kind",
  "type",
  "tier",
  "grace_seconds",
  "pay_by_link",
  "window_end",
  "created_at",
  "appointment_id",
  "technician_id",
  "staff",
  "grant_id",
  "purpose",
  "granted",
]);

const facts = [
  ...SOURCES.flatMap(([source]) => Object.values(source.reads(pass, () => "?1").facts)),
  wroteAtSql("r"),
].join("\n");
const consents = "FROM consents c WHERE c.person_id";
const tables = [
  ...new Set([...`${facts}\n${consents}`.matchAll(/(?:FROM|JOIN) ([a-z_]+)/g)].map(([, name]) => name ?? "")),
]
  .filter((name) => !(name in NOT_TOLD) && !name.startsWith("flow_"))
  .toSorted();
const triggers = db
  .prepare("SELECT tbl_name AS name, sql FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'flow_events_%'")
  .all()
  .map(({ name, sql }) => ({ table: String(name), sql: String(sql) }));
const changedOf = (table: string) =>
  triggers
    .filter((each) => each.table === table)
    .flatMap(({ sql }) => /UPDATE OF ([a-z_, ]+) ON/.exec(sql)?.[1]?.split(", ") ?? []);

/** The writes a trigger tells of, in each file that counts its changed rows so. */
function besideTold(counted: RegExp): string[] {
  const told = new Set(
    triggers.map(({ table, sql }) => `${sql.includes("AFTER INSERT") ? "INSERT INTO" : "UPDATE"} ${table}`),
  );
  const beside = globSync("src/**/*.ts").flatMap((file) => {
    const text = readFileSync(file, "utf8");
    if (!counted.test(text)) return [];
    const written = [...text.matchAll(/(INSERT|UPDATE)(?: OR [A-Z]+)?( INTO)? ([a-z_]+)([^`"]*)/g)];
    return written
      .filter(([, verb, , table = "", rest = ""]) => {
        // An update is told of by the columns it sets; one whose columns are put in as it runs may set any.
        const sets = rest.split("WHERE")[0] ?? "";
        const isTold = changedOf(table).some((column) => new RegExp(`\\b${column} = `).test(sets));
        return verb === "INSERT" || isTold || /SET\s+(?:\$\{|\()/.test(sets);
      })
      .map(([, verb, into = "", table]) => `${verb}${into} ${table}`)
      .filter((write) => told.has(write))
      .map((write) => `${file.replaceAll("\\", "/")}: ${write}`);
  });
  return beside.toSorted();
}

describe("what tells the flows of a change", () => {
  it.each(tables)("is there for a row written in %s", (table) => {
    expect(triggers.some((each) => each.table === table && each.sql.includes("AFTER INSERT"))).toBe(true);
  });

  it.each(tables.filter((table) => table !== "custom_orders"))(
    "is there for each column of %s they ask of",
    (table) => {
      const columns = db
        .prepare("SELECT name FROM pragma_table_info(?)")
        .all(table)
        .map(({ name }) => String(name));
      // Only the facts that read this table, so a column of the same name elsewhere asks nothing of it.
      const reading = facts.split("\n").join(" ");
      const aliases = [...reading.matchAll(new RegExp(`(?:FROM|JOIN) ${table}(?: ([a-z_]+))?`, "g"))].map(
        ([, alias]) => alias ?? table,
      );
      const asked = columns.filter((column) =>
        aliases.some((alias) => new RegExp(`\\b${alias}\\.${column}\\b`).test(reading)),
      );
      const told = changedOf(table);
      expect(
        asked.filter(
          (column) =>
            !SET_ONCE.has(column) &&
            !told.includes(column) &&
            `${table}.${column}` !== "person_attribution.person_id" &&
            !["consents", "credit_ledger"].includes(table),
        ),
      ).toEqual([]);
    },
  );

  it("is in the batch of each write that calls an order off or gives its money back", () => {
    const writes = globSync("src/domain/**/*.ts").flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [
        ...text.matchAll(
          /UPDATE custom_orders[^`]*(?:state = 'cancelled'|refunded_at = \?)[^`]*`,?\s*\)\s*\.bind\([^)]*\),\s*(\w+)/g,
        ),
      ].map(([, next]) => ({ file, next }));
    });
    expect(writes).toHaveLength(3);
    expect(writes.filter(({ next }) => next !== "tellOfOrder")).toEqual([]);
  });

  it("writes no row beside a statement whose changed rows are counted as exactly one", () => {
    expect(besideTold(/changes(?: \?\? 0\))? [!=]== 1/)).toEqual([
      // None is the one counted: a chat a message is filed in, an order made, and a visit cancelled once the change is
      // claimed.
      "src/domain/care/file-inbound.ts: UPDATE conversations",
      "src/domain/purchasing/custom-orders.ts: INSERT INTO custom_orders",
      "src/domain/visits/visit-cancel.ts: UPDATE appointments",
    ]);
  });

  it("writes no row beside a statement whose changed rows are added up", () => {
    expect(besideTold(/\+=? \(?[\w.[\]?]*\bchanges\b/)).toEqual([]);
  });
});
