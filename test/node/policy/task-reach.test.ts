// Each task's city is read from the record its queue names (src/domain/ops/task-reach.ts). Looked up in another table,
// a task is in no city, and goes from the board of everyone who sees less than the whole country, and from everyone's
// once a city is chosen.

import { describe, expect, it } from "vitest";
import { STAFF_TASK_QUEUES } from "../../../src/domain/ops/staff-tasks.ts";
import { taskWithinReach } from "../../../src/domain/ops/task-reach.ts";
import { QUEUES } from "../../../src/domain/ops/task-queues.ts";

/** The table a queue's column names a row of: its own for `id`, else the one the column refers to. */
const REFERS_TO: Readonly<Record<string, string>> = {
  person_id: "people",
  appointment_id: "appointments",
  visit_id: "appointments",
  call_id: "calls",
};

/** What is between the brackets of the subselect a query calls `alias`. */
function subselectNamed(sql: string, alias: string): string | undefined {
  const end = sql.search(new RegExp(`\\) ${alias}\\b`));
  let open = 0;
  for (let at = end; at >= 0; at--) {
    if (sql[at] === ")") open++;
    if (sql[at] === "(" && --open === 0) return sql.slice(at + 1, end);
  }
  return undefined;
}

function tableNamed(sql: string): string | undefined {
  const [, alias = "", column = "id"] = /(\w+)\.(?:(\w+) AS id\b|id,)/.exec(sql) ?? [];
  if (alias === "") return undefined;
  if (column !== "id") return REFERS_TO[column];
  const table = new RegExp(`(?:FROM|JOIN) (\\w+) ${alias}\\b`).exec(sql)?.[1];
  return table ?? tableNamed(subselectNamed(sql, alias) ?? "");
}

describe("the city a task is in", () => {
  it.each([...QUEUES, ...STAFF_TASK_QUEUES].map(({ group, sql }) => [group, sql] as const))(
    "is read from the record the queue names: %s",
    (group, sql) => {
      const reach = taskWithinReach(group, "t.id", "?1");
      // One whose rows are in two tables is read from both, by the first here.
      const read = (/FROM (\w+) place_record/.exec(reach) ??
        /FROM \(SELECT \w+\.id, \w+\.person_id FROM (\w+)/.exec(reach))?.[1];
      expect(read).toBeDefined();
      expect(read).toBe(tableNamed(sql));
    },
  );

  it("is looked up by the row a queue's subselect takes its id from, not by another it joins", () => {
    const owed = (id: string) =>
      `SELECT o.id AS id FROM (SELECT ${id}, (SELECT MAX(at) FROM events) AS at
         FROM payments p JOIN refunds r ON r.payment_id = p.id) o JOIN people pe ON pe.id = o.person_id`;
    expect(tableNamed(owed("p.id"))).toBe("payments");
    expect(tableNamed(owed("r.id"))).toBe("refunds");
    expect(tableNamed(owed("p.person_id AS id"))).toBe("people");
  });
});
