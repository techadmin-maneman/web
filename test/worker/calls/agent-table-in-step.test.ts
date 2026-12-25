// The agents whose calls go by what was approved, whatever somebody does to them at the provider (./agent-table-rows.ts).

import { expect, it } from "vitest";
import { STANDINGS } from "../../fixtures/agent-standings.ts";
import { heldInEach, NOT_THERE, TABLES } from "./agent-table-rows.ts";

heldInEach(TABLES.inStep);

it("is of every state there is, with the tables beside it", () => {
  expect([...Object.values(TABLES).flat(), ...NOT_THERE].toSorted()).toEqual(Object.keys(STANDINGS).toSorted());
});
