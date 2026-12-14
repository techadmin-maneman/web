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
};

function tableNamed(sql: string): string | undefined {
  const [, alias = "", column = ""] = /(\w+)\.(\w+) AS id/.exec(sql) ?? [];
  if (column !== "id") return REFERS_TO[column];
  return new RegExp(`(?:FROM|JOIN) (\\w+) ${alias}\\b`).exec(sql)?.[1];
}

describe("the city a task is in", () => {
  it.each([...QUEUES, ...STAFF_TASK_QUEUES].map(({ group, sql }) => [group, sql] as const))(
    "is read from the record the queue names: %s",
    (group, sql) => {
      const read = /FROM (\w+) place_record/.exec(taskWithinReach(group, "t.id", "?1"))?.[1];
      expect(read).toBeDefined();
      expect(read).toBe(tableNamed(sql));
    },
  );
});
