// Every message a seeded flow sends after a wait for a time has a kind the engine writes it as, and no other has.

import { expect, it } from "vitest";
import { TIMED_KINDS } from "../../../src/domain/flows/step-kinds.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";

/** The flows whose messages wait for a time. */
const TIMED = ["day", "after", "fit", "service", "credits", "next", "own"];
/** Sent by the technician's taps, or as they are marked. */
const AT_ONCE = [
  "technician_on_the_way_v1",
  "technician_at_gate_v1",
  "technician_running_late_v1",
  "technician_arrived_v1",
  "own_patch_welcome_v1",
];

it("names the kind of each timed message, and of no message that goes at once", () => {
  const rows = databaseThrough().prepare("SELECT flow_id, definition FROM flow_versions").all();
  const templates = rows
    .filter((row) => TIMED.includes(String(row.flow_id)))
    .flatMap((row) => FlowDefinition.parse(JSON.parse(String(row.definition))).steps)
    .flatMap((step) => (step.kind === "message" ? [step.template] : []));
  expect([...new Set(templates)].sort()).toEqual([...Object.keys(TIMED_KINDS), ...AT_ONCE].sort());
});
