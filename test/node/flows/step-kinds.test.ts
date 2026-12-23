// Every message a seeded flow sends after a wait for a time has a kind the engine writes it as, and no other has.

import { expect, it } from "vitest";
import { approvedTemplate } from "../../../src/config/approved-templates.ts";
import { inPlaceOf } from "../../../src/domain/flows/step-kinds.ts";
import { hasStop } from "../../../src/domain/messages/template-form.ts";
import { mayGoAs } from "../../../src/policy/own-messages.ts";
import { TIMED_KINDS, UNDER_LAUNCHES, type TimedTemplate } from "../../../src/policy/timed-messages.ts";
import { FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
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

it("files each of them as a copy of it goes: under launches as marketing with its stop button, else as a visit's", () => {
  for (const template of Object.keys(TIMED_KINDS) as TimedTemplate[]) {
    const isPromotional = UNDER_LAUNCHES.has(TIMED_KINDS[template]);
    const form = approvedTemplate(template);
    expect(mayGoAs(isPromotional ? "promotional" : "visit", form?.category ?? ""), template).toBe(true);
    if (isPromotional) expect(hasStop(form?.buttons ?? []), template).toBe(true);
  }
});

it("knows the messages one path has in another's place the evening before a visit, and none on its own path", () => {
  const [row] = databaseThrough()
    .prepare("SELECT definition FROM flow_versions WHERE flow_id = 'day' ORDER BY version DESC LIMIT 1")
    .all();
  const day = FlowDefinition.parse(JSON.parse(String(row?.definition)));
  // Asked of each run a pass reads, so worked out once a version.
  expect(inPlaceOf(day)).toBe(inPlaceOf(day));
  const all = ["own_patch_reminder", "reminder_questions", "reminder"];
  const inPlace = (steps: readonly FlowStep[]) =>
    Object.fromEntries([...inPlaceOf({ ...day, steps })].map(([step, others]) => [step, others.toSorted()]));
  const [own = "", asks = "", plain = ""] = all;
  expect(inPlace(day.steps)).toEqual(Object.fromEntries(all.map((step) => [step, all.toSorted()])));
  // The plain one followed by the own patch's, so that one run sends both.
  const steps = day.steps.map((step) => (step.id === plain && step.kind === "message" ? { ...step, next: own } : step));
  expect(inPlace(steps)).toEqual({ [own]: [own, asks], [asks]: all.toSorted(), [plain]: [plain, asks] });
});
